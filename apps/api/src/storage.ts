import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_FILE_SIZE = 10 * 1024 * 1024;
const storageRoot = path.resolve(process.env.UPLOAD_DIR ?? "uploads");

export function storagePath(storageKey: string): string {
  const resolved = path.resolve(storageRoot, storageKey);
  if (resolved !== storageRoot && !resolved.startsWith(`${storageRoot}${path.sep}`)) {
    throw new Error("Invalid storage key");
  }
  return resolved;
}

export async function savePdf(storageKey: string, content: Buffer): Promise<void> {
  const destination = storagePath(storageKey);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, content, { flag: "wx" });
}

export async function deleteStoredFile(storageKey: string): Promise<void> {
  try {
    await unlink(storagePath(storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
}

export function isPdfSignature(content: Buffer): boolean {
  return content.subarray(0, 5).toString("ascii") === "%PDF-";
}

export function displayFileName(fileName: string): string {
  const baseName = path.basename(fileName).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (baseName || "document.pdf").slice(0, 255);
}
