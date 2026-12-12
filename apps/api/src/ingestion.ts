import { readFile } from "node:fs/promises";
import { prisma } from "./db";
import { generateEmbeddings } from "./ai";
import { storagePath } from "./storage";

type PdfTextItem = { str?: string };
type PdfJsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

type PageChunk = {
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  content: string;
};

const CHUNK_SIZE = 3000;
const CHUNK_OVERLAP = 300;

async function loadPdfJs(): Promise<PdfJsModule> {
  // pdfjs-dist is ESM-only. Keeping this import dynamic lets the CommonJS API
  // build use the package without changing the repository module system.
  const dynamicImport = new Function(
    "specifier",
    "return import(specifier)",
  ) as (specifier: string) => Promise<PdfJsModule>;

  return dynamicImport("pdfjs-dist/legacy/build/pdf.mjs");
}

function splitPageText(text: string, pageNumber: number, startIndex: number): PageChunk[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }

  const chunks: PageChunk[] = [];
  let offset = 0;
  let chunkIndex = startIndex;

  while (offset < normalized.length) {
    const end = Math.min(offset + CHUNK_SIZE, normalized.length);
    let boundary = end;

    if (end < normalized.length) {
      const lastSpace = normalized.lastIndexOf(" ", end);
      if (lastSpace > offset + CHUNK_SIZE / 2) {
        boundary = lastSpace;
      }
    }

    const content = normalized.slice(offset, boundary).trim();
    if (content) {
      chunks.push({
        chunkIndex,
        pageStart: pageNumber,
        pageEnd: pageNumber,
        content,
      });
      chunkIndex += 1;
    }

    if (boundary >= normalized.length) {
      break;
    }

    offset = Math.max(boundary - CHUNK_OVERLAP, offset + 1);
  }

  return chunks;
}

export async function extractPdfChunks(storageKey: string): Promise<{
  pageCount: number;
  chunks: PageChunk[];
}> {
  const pdfjs = await loadPdfJs();
  const content = await readFile(storagePath(storageKey));
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(content),
    useWorkerFetch: false,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;
  const chunks: PageChunk[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => (item as PdfTextItem).str ?? "")
        .join(" ");
      chunks.push(...splitPageText(pageText, pageNumber, chunks.length));
      page.cleanup();
    }
  } finally {
    await pdf.cleanup();
  }

  return { pageCount: pdf.numPages, chunks };
}

export async function processDocumentVersion(versionId: string): Promise<void> {
  const version = await prisma.documentVersion.findUnique({
    where: { id: versionId },
    include: { document: { include: { currentVersion: true } } },
  });

  if (!version) {
    return;
  }

  await prisma.documentVersion.update({
    where: { id: versionId },
    data: { status: "PROCESSING" },
  });

  try {
    const { chunks } = await extractPdfChunks(version.storageKey);
    if (chunks.length === 0) {
      throw new Error("PDF contains no extractable text");
    }
    const embeddings = await generateEmbeddings(chunks.map((chunk) => chunk.content));

    await prisma.$transaction(async (transaction) => {
      await transaction.documentChunk.deleteMany({ where: { versionId } });
      if (chunks.length > 0) {
        await transaction.documentChunk.createMany({
          data: chunks.map((chunk, index) => ({
            ...chunk,
            versionId,
            embedding: embeddings[index],
          })),
        });
      }

      const current = await transaction.document.findUnique({
        where: { id: version.documentId },
        select: { currentVersionId: true, currentVersion: { select: { versionNumber: true } } },
      });
      const shouldBecomeCurrent =
        !current?.currentVersion ||
        current.currentVersion.versionNumber <= version.versionNumber;

      await transaction.documentVersion.update({
        where: { id: versionId },
        data: { status: shouldBecomeCurrent ? "READY" : "ARCHIVED" },
      });

      if (shouldBecomeCurrent) {
        await transaction.document.update({
          where: { id: version.documentId },
          data: {
            currentVersionId: versionId,
            versions: {
              updateMany: {
                where: { id: { not: versionId }, status: "READY" },
                data: { status: "ARCHIVED" },
              },
            },
          },
        });
      }
    });
  } catch (error) {
    await prisma.documentChunk.deleteMany({ where: { versionId } }).catch(() => undefined);
    await prisma.documentVersion.updateMany({
      where: { id: versionId },
      data: { status: "FAILED" },
    });
    throw error;
  }
}
