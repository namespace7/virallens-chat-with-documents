"use client";

import { useState } from "react";
import AppSidebar from "@/components/app-sidebar";
import ChatPanel from "@/components/chat-panel";
import { mockDocuments } from "@/lib/mock-documents";

export default function DocumentWorkspace() {
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(
    null,
  );

  const selectedDocument =
    mockDocuments.find((document) => document.id === selectedDocumentId) ??
    null;

  return (
    <div className="flex h-screen overflow-hidden">
      <AppSidebar
        documents={mockDocuments}
        selectedDocumentId={selectedDocumentId}
        onSelectDocument={setSelectedDocumentId}
      />

      <ChatPanel selectedDocument={selectedDocument} />
    </div>
  );
}
