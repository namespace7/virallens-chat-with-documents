import "dotenv/config";
import crypto from "node:crypto";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "./db";
import { generateEmbedding, generateGroundedAnswer } from "./ai";
import {
  asEmbedding,
  isOverviewQuestion,
  normalizeEvidenceText,
  rankChunks,
  selectOverviewChunks,
  type RetrievedChunk,
} from "./retrieval";
import {
  getAuthUser,
  login,
  loginSchema,
  logout,
  requireAuth,
  signup,
  signupSchema,
} from "./auth";
import { processDocumentVersion } from "./ingestion";
import {
  deleteStoredFile,
  displayFileName,
  isPdfSignature,
  MAX_FILE_SIZE,
  savePdf,
} from "./storage";

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
});

app.disable("x-powered-by");
app.use(
  cors({
    origin: process.env.WEB_ORIGIN || "http://localhost:3000",
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));

function userResponse(user: { id: string; email: string }) {
  return { id: user.id, email: user.email };
}

const documentIdSchema = z.string().uuid();
const chatQuestionSchema = z.object({
  question: z.string().trim().min(1).max(2000),
});
const RETRIEVAL_TOP_K = 5;
const configuredRetrievalScore = Number(process.env.RETRIEVAL_MIN_SCORE ?? "0.25");
const RETRIEVAL_MIN_SCORE = Number.isFinite(configuredRetrievalScore)
  ? Math.min(1, Math.max(-1, configuredRetrievalScore))
  : 0.25;

function logChatDiagnostic(details: Record<string, unknown>): void {
  if (process.env.NODE_ENV !== "production") {
    console.info("[chat-diagnostic]", JSON.stringify(details));
  }
}

app.get("/health", async (_request, response, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.status(200).json({
      status: "ok",
      service: "virallens-api",
      database: "ok",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/auth/signup", async (request, response, next) => {
  try {
    const result = signupSchema.safeParse(request.body);
    if (!result.success) {
      response.status(400).json({ error: "Invalid email or password" });
      return;
    }

    const user = await signup(result.data.email, result.data.password, response);
    response.status(201).json({ user: userResponse(user) });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      response.status(409).json({ error: "An account already exists for that email" });
      return;
    }
    next(error);
  }
});

app.post("/auth/login", async (request, response, next) => {
  try {
    const result = loginSchema.safeParse(request.body);
    if (!result.success) {
      response.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const user = await login(result.data.email, result.data.password, response);
    if (!user) {
      response.status(401).json({ error: "Invalid email or password" });
      return;
    }

    response.status(200).json({ user: userResponse(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/auth/logout", async (request, response, next) => {
  try {
    await logout(request, response);
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/auth/me", requireAuth, (request, response) => {
  response.status(200).json({ user: userResponse(request.authUser!) });
});

function requirePdfUpload(request: express.Request, response: express.Response): Buffer | null {
  const file = request.file;
  if (!file) {
    response.status(400).json({ error: "A PDF file is required in the file field" });
    return null;
  }

  if (!isPdfSignature(file.buffer)) {
    response.status(400).json({ error: "The uploaded file is not a valid PDF" });
    return null;
  }

  return file.buffer;
}

async function createAndProcessVersion(
  userId: string,
  documentId: string | null,
  originalName: string,
  content: Buffer,
): Promise<{ documentId: string; versionId: string; status: string; versionNumber: number }> {
  let versionId = "";
  let storageKey = "";
  let createdDocumentId = documentId;
  let processingStarted = false;

  try {
    const created = await prisma.$transaction(async (transaction) => {
      let targetDocument;
      if (documentId) {
        targetDocument = await transaction.document.findFirst({
          where: { id: documentId, userId },
          select: { id: true },
        });
        if (!targetDocument) {
          throw Object.assign(new Error("Document not found"), { statusCode: 404 });
        }
      } else {
        targetDocument = await transaction.document.create({
          data: { userId, name: displayFileName(originalName) },
          select: { id: true },
        });
        createdDocumentId = targetDocument.id;
      }

      const latestVersion = await transaction.documentVersion.findFirst({
        where: { documentId: targetDocument.id },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const versionNumber = (latestVersion?.versionNumber ?? 0) + 1;
      storageKey = `${userId}/${targetDocument.id}/${crypto.randomUUID()}.pdf`;

      const version = await transaction.documentVersion.create({
        data: {
          documentId: targetDocument.id,
          versionNumber,
          storageKey,
          mimeType: "application/pdf",
          sizeBytes: BigInt(content.length),
        },
        select: { id: true, documentId: true, versionNumber: true },
      });
      versionId = version.id;
      return version;
    });

    await savePdf(storageKey, content);
    processingStarted = true;
    await processDocumentVersion(versionId);

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: created.id },
      select: { status: true },
    });
    return {
      documentId: created.documentId,
      versionId: created.id,
      status: version.status,
      versionNumber: created.versionNumber,
    };
  } catch (error) {
    // Once processing starts, retain the FAILED version and file for status
    // visibility and debugging. The previous current version is untouched.
    if (!processingStarted) {
      if (versionId) {
        await prisma.documentVersion.deleteMany({ where: { id: versionId } });
      }
      if (createdDocumentId && !documentId) {
        await prisma.document.deleteMany({ where: { id: createdDocumentId, userId } });
      }
      if (storageKey) {
        await deleteStoredFile(storageKey);
      }
    }
    throw error;
  }
}

app.post("/documents", requireAuth, upload.single("file"), async (request, response, next) => {
  try {
    const content = requirePdfUpload(request, response);
    if (!content) return;

    const result = await createAndProcessVersion(
      request.authUser!.id,
      null,
      request.file!.originalname,
      content,
    );
    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/documents/:documentId/versions", requireAuth, upload.single("file"), async (request, response, next) => {
  try {
    const parsedId = documentIdSchema.safeParse(request.params.documentId);
    if (!parsedId.success) {
      response.status(404).json({ error: "Document not found" });
      return;
    }
    const content = requirePdfUpload(request, response);
    if (!content) return;

    const result = await createAndProcessVersion(
      request.authUser!.id,
      parsedId.data,
      request.file!.originalname,
      content,
    );
    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/documents", requireAuth, async (request, response, next) => {
  try {
    const documents = await prisma.document.findMany({
      where: { userId: request.authUser!.id },
      orderBy: { updatedAt: "desc" },
      include: {
        currentVersion: {
          select: { id: true, versionNumber: true, sizeBytes: true, status: true },
        },
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { id: true, versionNumber: true, sizeBytes: true, status: true },
        },
      },
    });

    response.status(200).json({
      documents: documents.map((document) => ({
        id: document.id,
        name: document.name,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
        currentVersion: document.currentVersion
          ? {
              ...document.currentVersion,
              sizeBytes: document.currentVersion.sizeBytes.toString(),
            }
          : null,
        latestVersion: document.versions[0]
          ? {
              ...document.versions[0],
              sizeBytes: document.versions[0].sizeBytes.toString(),
            }
          : null,
      })),
    });
  } catch (error) {
    next(error);
  }
});

function abstainedResponse(answer: string) {
  return {
    answer,
    citations: [],
    abstained: true,
  };
}

function validateCitations(
  answer: Awaited<ReturnType<typeof generateGroundedAnswer>>,
  retrieved: RetrievedChunk[],
): { page: number; excerpt: string }[] | null {
  if (answer.abstained) {
    logChatDiagnostic({
      generatedAbstained: true,
      generatedCitationCount: answer.citations.length,
      citationValidationReason: "model_abstained",
    });
    return [];
  }

  const sources = new Map(retrieved.map((chunk) => [chunk.id, chunk]));
  const citations: { page: number; excerpt: string }[] = [];
  for (const citation of answer.citations) {
    const source = sources.get(citation.chunkId);
    const excerpt = normalizeEvidenceText(citation.excerpt);
    if (!source) {
      logChatDiagnostic({
        generatedAbstained: false,
        generatedCitationCount: answer.citations.length,
        citationValidationReason: "unknown_retrieved_chunk",
        citationIndex: citations.length,
      });
      return null;
    }
    if (citation.page < source.pageStart || citation.page > source.pageEnd) {
      logChatDiagnostic({
        generatedAbstained: false,
        generatedCitationCount: answer.citations.length,
        citationValidationReason: "page_out_of_range",
        citationIndex: citations.length,
      });
      return null;
    }
    if (!excerpt || !normalizeEvidenceText(source.content).includes(excerpt)) {
      logChatDiagnostic({
        generatedAbstained: false,
        generatedCitationCount: answer.citations.length,
        citationValidationReason: "excerpt_not_in_retrieved_chunk",
        citationIndex: citations.length,
        excerptLength: excerpt.length,
      });
      return null;
    }
    citations.push({ page: citation.page, excerpt });
  }

  if (citations.length === 0) {
    logChatDiagnostic({
      generatedAbstained: false,
      generatedCitationCount: answer.citations.length,
      citationValidationReason: "no_citations",
    });
    return null;
  }
  return citations;
}

app.post("/documents/:documentId/chat", requireAuth, async (request, response, next) => {
  try {
    const parsedId = documentIdSchema.safeParse(request.params.documentId);
    const parsedQuestion = chatQuestionSchema.safeParse(request.body);
    if (!parsedId.success) {
      response.status(404).json({ error: "Document not found" });
      return;
    }
    if (!parsedQuestion.success) {
      response.status(400).json({ error: "Question must contain between 1 and 2000 characters" });
      return;
    }

    const document = await prisma.document.findFirst({
      where: { id: parsedId.data, userId: request.authUser!.id },
      include: {
        currentVersion: {
          include: {
            chunks: {
              select: {
                id: true,
                chunkIndex: true,
                pageStart: true,
                pageEnd: true,
                content: true,
                embedding: true,
              },
            },
          },
        },
      },
    });

    if (!document) {
      response.status(404).json({ error: "Document not found" });
      return;
    }

    const currentVersion = document.currentVersion;
    if (
      !currentVersion ||
      currentVersion.documentId !== document.id ||
      currentVersion.status !== "READY"
    ) {
      response.status(200).json(abstainedResponse("This document is not ready for questions yet."));
      return;
    }

    const questionEmbedding = await generateEmbedding(parsedQuestion.data.question);
    const validEmbeddings = currentVersion.chunks
      .map((chunk) => asEmbedding(chunk.embedding))
      .filter((embedding): embedding is number[] => embedding !== null);
    const storedDimensions = [...new Set(validEmbeddings.map((embedding) => embedding.length))];
    const ranked = rankChunks(currentVersion.chunks, questionEmbedding, RETRIEVAL_TOP_K);
    const overviewQuestion = isOverviewQuestion(parsedQuestion.data.question);
    const passesSimilarityThreshold = ranked.length > 0 && ranked[0].score >= RETRIEVAL_MIN_SCORE;
    const retrieved = passesSimilarityThreshold
      ? ranked
      : overviewQuestion
        ? selectOverviewChunks(currentVersion.chunks, questionEmbedding, RETRIEVAL_TOP_K)
        : [];

    const diagnosticBase = {
      documentId: document.id,
      activeVersionId: currentVersion.id,
      chunkCount: currentVersion.chunks.length,
      validEmbeddingCount: validEmbeddings.length,
      storedEmbeddingDimensions: storedDimensions,
      queryEmbeddingDimensions: questionEmbedding.length,
      retrievedChunkCount: retrieved.length,
      similarityScores: retrieved.map((chunk) => Number(chunk.score.toFixed(6))),
      retrievalThreshold: RETRIEVAL_MIN_SCORE,
      overviewQuestion,
    };

    if (retrieved.length === 0) {
      logChatDiagnostic({ ...diagnosticBase, llmCalled: false, citationValidationPassed: false });
      response.status(200).json(
        abstainedResponse("I could not find enough relevant evidence in this document to answer that."),
      );
      return;
    }

    logChatDiagnostic({ ...diagnosticBase, llmCalled: true, citationValidationPassed: null });
    let generated: Awaited<ReturnType<typeof generateGroundedAnswer>>;
    try {
      generated = await generateGroundedAnswer(parsedQuestion.data.question, retrieved);
    } catch (error) {
      logChatDiagnostic({ ...diagnosticBase, llmCalled: true, citationValidationPassed: false });
      throw error;
    }
    const citations = validateCitations(generated, retrieved);
    logChatDiagnostic({
      ...diagnosticBase,
      llmCalled: true,
      citationValidationPassed: citations !== null,
    });
    if (citations === null) {
      response.status(200).json(
        abstainedResponse("I could not produce a supported answer from the document evidence."),
      );
      return;
    }

    response.status(200).json({
      answer: generated.answer,
      citations,
      abstained: generated.abstained,
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/documents/:documentId", requireAuth, async (request, response, next) => {
  try {
    const parsedId = documentIdSchema.safeParse(request.params.documentId);
    if (!parsedId.success) {
      response.status(404).json({ error: "Document not found" });
      return;
    }

    const document = await prisma.document.findFirst({
      where: { id: parsedId.data, userId: request.authUser!.id },
      include: { versions: { select: { storageKey: true } } },
    });
    if (!document) {
      response.status(404).json({ error: "Document not found" });
      return;
    }

    // Remove files first. If storage cleanup fails, retain the database record
    // so the operation can be retried instead of leaving an orphaned file.
    await Promise.all(document.versions.map((version) => deleteStoredFile(version.storageKey)));
    // Cascades remove all versions, chunks, and embeddings after file cleanup.
    await prisma.document.delete({ where: { id: document.id } });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    response.status(413).json({ error: "PDF files must be 10 MB or smaller" });
    return;
  }
  if ((error as { statusCode?: number }).statusCode === 404) {
    response.status(404).json({ error: "Document not found" });
    return;
  }
  console.error("request failed", error instanceof Error ? error.name : "unknown error");
  response.status(500).json({ error: "Internal server error" });
};

app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ViralLens API listening on http://localhost:${PORT}`);
  });
}

export { app };
