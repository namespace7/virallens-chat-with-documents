import type { AuthUser, Document, VersionStatus } from "@/lib/api";

type AppSidebarProps = {
  user: AuthUser;
  documents: Document[];
  selectedDocumentId: string | null;
  uploadError: string | null;
  isUploading: boolean;
  onSelectDocument: (documentId: string) => void;
  onFilesSelected: (files: File[]) => void;
  onLogout: () => void;
};

function formatFileSize(sizeBytes: string | null): string {
  if (!sizeBytes) {
    return "Processing";
  }

  const bytes = Number(sizeBytes);
  if (!Number.isFinite(bytes)) {
    return "PDF";
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusLabel(status: VersionStatus | null): string {
  switch (status) {
    case "READY":
      return "Ready";
    case "FAILED":
      return "Processing failed";
    case "ARCHIVED":
      return "Archived";
    default:
      return "Processing";
  }
}

export default function AppSidebar({
  user,
  documents,
  selectedDocumentId,
  uploadError,
  isUploading,
  onSelectDocument,
  onFilesSelected,
  onLogout,
}: AppSidebarProps) {
  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-zinc-200 bg-white">
      <div className="flex h-16 items-center gap-3 border-b border-zinc-200 px-6">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white">
          V
        </div>
        <span className="text-lg font-semibold tracking-tight text-zinc-900">
          ViralLens
        </span>
      </div>

      <div className="p-5">
        <label
          htmlFor="document-upload"
          className={`flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white transition ${
            isUploading
              ? "cursor-wait opacity-60"
              : "cursor-pointer hover:bg-indigo-700"
          }`}
        >
          {isUploading ? "Uploading…" : "+ Upload documents"}
        </label>

        <input
          id="document-upload"
          type="file"
          accept=".pdf,application/pdf"
          multiple
          disabled={isUploading}
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            onFilesSelected(files);
            event.currentTarget.value = "";
          }}
        />

        <p className="mt-2 text-xs text-zinc-400">
          PDF files only. Maximum 10 MB per file.
        </p>

        {uploadError && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700"
          >
            {uploadError}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Your documents
          </h2>
          <span className="text-xs text-zinc-400">{documents.length}</span>
        </div>

        {documents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-200 px-3 py-5 text-center text-xs leading-5 text-zinc-400">
            Upload a PDF to create your first document.
          </p>
        ) : (
          <div className="space-y-1">
            {documents.map((document) => {
              const isSelected = document.id === selectedDocumentId;
              const status =
                document.latestVersion?.status ?? document.currentVersion?.status ?? null;
              const displayVersion =
                document.latestVersion ?? document.currentVersion;

              return (
                <button
                  key={document.id}
                  type="button"
                  onClick={() => onSelectDocument(document.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition ${
                    isSelected ? "bg-indigo-50" : "hover:bg-zinc-50"
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-red-50 text-xs font-semibold text-red-600">
                    PDF
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-800">
                      {document.name}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {formatFileSize(displayVersion?.sizeBytes ?? null)}
                      <span aria-hidden="true"> · </span>
                      {statusLabel(status)}
                    </p>
                  </div>

                  {isSelected && (
                    <span className="h-2 w-2 rounded-full bg-indigo-600" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-t border-zinc-200 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold uppercase text-indigo-700">
            {user.email.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-800">
              {user.email}
            </p>
            <button
              type="button"
              onClick={onLogout}
              className="mt-0.5 text-xs text-zinc-400 transition hover:text-zinc-700"
            >
              Log out
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
