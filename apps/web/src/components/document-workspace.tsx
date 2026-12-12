"use client";

import { useCallback, useEffect, useState } from "react";
import AppSidebar from "@/components/app-sidebar";
import AuthPanel from "@/components/auth-panel";
import ChatPanel from "@/components/chat-panel";
import {
  ApiError,
  getCurrentUser,
  getDocuments,
  logout,
  deleteDocument,
  uploadDocument,
  type AuthUser,
  type Document,
} from "@/lib/api";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

type AuthState = "checking" | "signed-out" | "signed-in";

export default function DocumentWorkspace() {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(
    null,
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [uploadingNames, setUploadingNames] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);

  const refreshDocuments = useCallback(async () => {
    const nextDocuments = await getDocuments();
    setDocuments(nextDocuments);
    setSelectedDocumentId((currentId) => {
      if (currentId && nextDocuments.some((document) => document.id === currentId)) {
        return currentId;
      }
      return nextDocuments[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const response = await getCurrentUser();
        if (cancelled) return;
        setUser(response.user);
        setAuthState("signed-in");
        await refreshDocuments();
      } catch (caughtError) {
        if (cancelled) return;
        if (caughtError instanceof ApiError && caughtError.status === 401) {
          setAuthState("signed-out");
        } else {
          setWorkspaceError("Unable to connect to the API. Please try again.");
          setAuthState("signed-out");
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshDocuments]);

  async function handleAuthenticated(nextUser: AuthUser) {
    setUser(nextUser);
    setAuthState("signed-in");
    setWorkspaceError(null);
    try {
      await refreshDocuments();
    } catch {
      setWorkspaceError("Your account is ready, but documents could not be loaded.");
    }
  }

  async function handleDeleteSelectedDocument() {
    if (!selectedDocumentId || isDeleting) {
      return;
    }
    if (!window.confirm("Delete this document and all of its processed data?")) {
      return;
    }

    setIsDeleting(true);
    setWorkspaceError(null);
    try {
      await deleteDocument(selectedDocumentId);
      await refreshDocuments();
    } catch (caughtError) {
      const message =
        caughtError instanceof ApiError
          ? caughtError.message
          : "The document could not be deleted. Please try again.";
      setWorkspaceError(message);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleLogout() {
    try {
      await logout();
    } finally {
      setWorkspaceError(null);
      setUser(null);
      setDocuments([]);
      setSelectedDocumentId(null);
      setAuthState("signed-out");
    }
  }

  async function handleFilesSelected(files: File[]) {
    setUploadError(null);

    const validFiles: File[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");

      if (!isPdf) {
        errors.push(`${file.name}: Only PDF files are supported.`);
      } else if (file.size === 0) {
        errors.push(`${file.name}: The file is empty.`);
      } else if (file.size > MAX_FILE_SIZE) {
        errors.push(`${file.name}: File exceeds the 10 MB limit.`);
      } else {
        validFiles.push(file);
      }
    }

    if (errors.length > 0) {
      setUploadError(errors.join(" "));
    }
    if (validFiles.length === 0) {
      return;
    }

    setUploadingNames(validFiles.map((file) => file.name));
    const uploadedDocumentIds: string[] = [];
    const uploadErrors: string[] = [];

    try {
      for (const file of validFiles) {
        try {
          const result = await uploadDocument(file);
          uploadedDocumentIds.push(result.documentId);
        } catch (caughtError) {
          const message =
            caughtError instanceof ApiError
              ? caughtError.message
              : "Upload failed. Please try again.";
          uploadErrors.push(`${file.name}: ${message}`);
        }
      }

      await refreshDocuments();
      const lastUploadedId = uploadedDocumentIds.at(-1);
      if (lastUploadedId) {
        setSelectedDocumentId(lastUploadedId);
      }

      if (uploadErrors.length > 0) {
        setUploadError(uploadErrors.join(" "));
      }
    } catch {
      setUploadError("Documents uploaded, but the document list could not be refreshed.");
    } finally {
      setUploadingNames([]);
    }
  }

  if (authState === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 text-sm text-zinc-500">
        Checking your session…
      </main>
    );
  }

  if (authState === "signed-out" || !user) {
    return (
      <AuthPanel
        onAuthenticated={handleAuthenticated}
        initialError={workspaceError}
      />
    );
  }

  const selectedDocument =
    documents.find((document) => document.id === selectedDocumentId) ?? null;

  return (
    <div className="flex h-screen overflow-hidden">
      <AppSidebar
        user={user}
        documents={documents}
        selectedDocumentId={selectedDocumentId}
        uploadError={uploadError || workspaceError}
        isUploading={uploadingNames.length > 0}
        onSelectDocument={setSelectedDocumentId}
        onFilesSelected={handleFilesSelected}
        onLogout={() => void handleLogout()}
      />
      <ChatPanel
        key={selectedDocumentId ?? "no-document"}
        selectedDocument={selectedDocument}
        isDeleting={isDeleting}
        onDeleteDocument={() => void handleDeleteSelectedDocument()}
      />
    </div>
  );
}
