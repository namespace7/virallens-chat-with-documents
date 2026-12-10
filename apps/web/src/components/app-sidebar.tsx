import type { Document } from "@/lib/mock-documents";

type AppSidebarProps = {
  documents: Document[];
  selectedDocumentId: string | null;
  uploadError: string | null;
  onSelectDocument: (documentId: string) => void;
  onFilesSelected: (files: File[]) => void;
};

export default function AppSidebar({
  documents,
  selectedDocumentId,
  uploadError,
  onSelectDocument,
  onFilesSelected,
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
          className="flex w-full cursor-pointer items-center justify-center rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-indigo-700"
        >
          + Upload documents
        </label>

        <input
          id="document-upload"
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            onFilesSelected(files);

            // Allows selecting the same file again.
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

      <div className="px-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Your documents
          </h2>
          <span className="text-xs text-zinc-400">{documents.length}</span>
        </div>

        <div className="space-y-1">
          {documents.map((document) => {
            const isSelected = document.id === selectedDocumentId;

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
                  {document.type}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-800">
                    {document.name}
                  </p>

                  <p className="text-xs text-zinc-400">
                    {document.size}
                    {document.status === "awaiting-upload" &&
                      " · Awaiting upload"}
                  </p>
                </div>

                {isSelected && (
                  <span className="h-2 w-2 rounded-full bg-indigo-600" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-auto border-t border-zinc-200 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-700">
            Y
          </div>
          <div>
            <p className="text-sm font-medium text-zinc-800">Your workspace</p>
            <p className="text-xs text-zinc-400">Personal account</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
