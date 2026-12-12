"use client";

import { useState, type FormEvent } from "react";
import { ApiError, chatWithDocument, type Citation, type Document } from "@/lib/api";

type ChatPanelProps = {
  selectedDocument: Document | null;
  isDeleting: boolean;
  onDeleteDocument: () => void;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  abstained?: boolean;
  error?: boolean;
};

export default function ChatPanel({
  selectedDocument,
  isDeleting,
  onDeleteDocument,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isSending, setIsSending] = useState(false);

  const isReady = selectedDocument?.currentVersion?.status === "READY";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = input.trim();

    if (!question || !selectedDocument || !isReady || isSending) {
      return;
    }

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
    };
    setMessages((previous) => [...previous, userMessage]);
    setInput("");
    setIsSending(true);

    try {
      const result = await chatWithDocument(selectedDocument.id, question);
      setMessages((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: result.answer,
          citations: result.citations,
          abstained: result.abstained,
        },
      ]);
    } catch (caughtError) {
      const message =
        caughtError instanceof ApiError
          ? caughtError.message
          : "The answer could not be loaded. Please try again.";
      setMessages((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: message,
          error: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-zinc-50">
      <header className="flex h-16 items-center justify-between border-b border-zinc-200 bg-white px-8">
        <div className="min-w-0">
          <h1 className="truncate font-semibold text-zinc-900">
            {selectedDocument ? selectedDocument.name : "Document assistant"}
          </h1>
          <p className="text-xs text-zinc-500">
            {selectedDocument
              ? isReady
                ? "Ask questions about this document"
                : "This document is still being processed"
              : "Select a document to start asking questions"}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {selectedDocument && (
            <button
              type="button"
              onClick={onDeleteDocument}
              disabled={isDeleting}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-500 transition hover:bg-red-50 hover:text-red-700 disabled:cursor-wait disabled:opacity-60"
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </button>
          )}
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              isReady
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            {isReady ? "Ready" : "Waiting"}
          </span>
        </div>
      </header>

      <section
        aria-live="polite"
        aria-busy={isSending}
        className="flex flex-1 flex-col overflow-y-auto px-6 py-10"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
          {messages.length === 0 ? (
            <div className="my-auto text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
                {selectedDocument
                  ? "Ask about this document"
                  : "Chat with your documents"}
              </h2>

              <p className="mt-2 text-sm text-zinc-500">
                {selectedDocument
                  ? isReady
                    ? "Answers will be grounded in retrieved document evidence."
                    : "You can ask questions when processing is complete."
                  : "Choose an uploaded PDF from the sidebar to begin."}
              </p>
            </div>
          ) : (
            messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${
                  message.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-5 py-4 ${
                    message.role === "user"
                      ? "bg-indigo-600 text-white"
                      : message.error || message.abstained
                        ? "border border-amber-200 bg-amber-50 text-amber-900"
                        : "border border-zinc-200 bg-white text-zinc-800 shadow-sm"
                  }`}
                >
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-60">
                    {message.role === "user"
                      ? "You"
                      : message.error
                        ? "Error"
                        : message.abstained
                          ? "Insufficient evidence"
                          : "ViralLens"}
                  </p>

                  <p className="whitespace-pre-wrap text-sm leading-7">
                    {message.content}
                  </p>

                  {message.role === "assistant" &&
                    !message.error &&
                    !message.abstained &&
                    message.citations &&
                    message.citations.length > 0 && (
                      <div className="mt-4 border-t border-zinc-200 pt-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                          Sources
                        </p>
                        <div className="space-y-2">
                          {message.citations.map((citation, index) => (
                            <div
                              key={`${citation.page}-${index}`}
                              className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600"
                            >
                              <p className="font-semibold text-zinc-700">
                                Page {citation.page}
                              </p>
                              <p className="mt-1 leading-5">“{citation.excerpt}”</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              </div>
            ))
          )}

          {isSending && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-zinc-200 bg-white px-5 py-4 text-sm text-zinc-500 shadow-sm">
                Searching your document and checking the evidence…
              </div>
            </div>
          )}
        </div>
      </section>

      <footer className="border-t border-zinc-200 bg-white px-6 py-5">
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl border border-zinc-300 bg-white p-2 shadow-sm"
        >
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={
              selectedDocument
                ? "Ask a question about this document..."
                : "Select a document first..."
            }
            aria-label="Your question"
            disabled={!selectedDocument || !isReady || isSending}
            maxLength={2000}
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-zinc-800 outline-none placeholder:text-zinc-400 disabled:cursor-not-allowed"
          />

          <button
            type="submit"
            disabled={!input.trim() || !selectedDocument || !isReady || isSending}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSending ? "Sending…" : "Send"}
          </button>
        </form>

        <p className="mt-3 text-center text-xs text-zinc-400">
          Answers include page references and abstain when evidence is insufficient.
        </p>
      </footer>
    </main>
  );
}
