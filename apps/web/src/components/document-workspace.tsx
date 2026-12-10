"use client";

import { useState } from "react";
import AppSidebar from "@/components/app-sidebar";
import ChatPanel from "@/components/chat-panel";
import { mockDocuments, type Document } from "@/lib/mock-documents";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentWorkspace() {
  const [documents, setDocuments] = useState<Document[]>(mockDocuments);

  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(
    null,
  );

  const [uploadError, setUploadError] = useState<string | null>(null);

  const selectedDocument =
    documents.find((document) => document.id === selectedDocumentId) ?? null;

  function handleFilesSelected(files: File[]) {
    setUploadError(null);

    const validFiles: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");

      if (!isPdf) {
        errors.push(`${file.name}: Only PDF files are supported.`);
        continue;
      }

      if (file.size === 0) {
        errors.push(`${file.name}: The file is empty.`);
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        errors.push(`${file.name}: File exceeds the 10 MB limit.`);
        continue;
      }

      validFiles.push(file);
    }

    if (validFiles.length > 0) {
      const newDocuments: Document[] = validFiles.map((file) => ({
        id: crypto.randomUUID(),
        name: file.name,
        size: formatFileSize(file.size),
        type: "PDF",
        status: "awaiting-upload",
      }));

      setDocuments((currentDocuments) => [
        ...currentDocuments,
        ...newDocuments,
      ]);

      // Select the most recently added document.
      setSelectedDocumentId(newDocuments[newDocuments.length - 1].id);
    }

    if (errors.length > 0) {
      setUploadError(errors.join(" "));
    }
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <AppSidebar
        documents={documents}
        selectedDocumentId={selectedDocumentId}
        uploadError={uploadError}
        onSelectDocument={setSelectedDocumentId}
        onFilesSelected={handleFilesSelected}
      />

      <ChatPanel selectedDocument={selectedDocument} />
    </div>
  );
}
