"use client";

import { useState, type FormEvent } from "react";
import type { Document } from "@/lib/mock-documents";

type ChatPanelProps = {
  selectedDocument: Document | null;
};

type Message = {
  id: string;
  role: "user" | "notice";
  content: string;
};

export default function ChatPanel({ selectedDocument }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const question = input.trim();

    if (!question) {
      return;
    }

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
    };

    const noticeMessage: Message = {
      id: crypto.randomUUID(),
      role: "notice",
      content:
        "The chat backend is not connected yet. Your question has not been analysed against any documents.",
    };

    setMessages((previousMessages) => [
      ...previousMessages,
      userMessage,
      noticeMessage,
    ]);

    setInput("");
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-zinc-50">
      <header className="flex h-16 items-center justify-between border-b border-zinc-200 bg-white px-8">
        <div>
          <h1 className="font-semibold text-zinc-900">
            {selectedDocument ? selectedDocument.name : "Document assistant"}
          </h1>

          <p className="text-xs text-zinc-500">
            {selectedDocument
              ? "Ask questions about this document"
              : "Ask questions about your uploaded documents"}
          </p>
        </div>

        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
          Prototype
        </span>
      </header>

      <section
        aria-live="polite"
        className="flex flex-1 flex-col overflow-y-auto px-6 py-10"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
          {messages.length === 0 ? (
            <div className="my-auto text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Chat with your documents
              </h2>

              <p className="mt-2 text-sm text-zinc-500">
                Ask a question and we&apos;ll help you find information in your
                documents.
              </p>

              <p className="mt-3 text-xs text-amber-700">
                Document analysis is not connected in this prototype.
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
                  className={`max-w-[80%] rounded-2xl px-5 py-4 ${
                    message.role === "user"
                      ? "bg-indigo-600 text-white"
                      : "border border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-60">
                    {message.role === "user" ? "You" : "Prototype notice"}
                  </p>

                  <p className="text-sm leading-7">{message.content}</p>
                </div>
              </div>
            ))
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
            placeholder="Ask a question about your documents..."
            aria-label="Your question"
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-zinc-800 outline-none placeholder:text-zinc-400"
          />

          <button
            type="submit"
            disabled={!input.trim()}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </form>

        <p className="mt-3 text-center text-xs text-zinc-400">
          Answers will be grounded in your uploaded documents once connected.
        </p>
      </footer>
    </main>
  );
}
