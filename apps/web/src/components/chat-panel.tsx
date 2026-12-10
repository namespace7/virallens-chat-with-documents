const messages = [
  {
    role: "user",
    content: "What is the refund period mentioned in the policy?",
  },
  {
    role: "assistant",
    content:
      "According to the Refund Policy document, customers can request a refund within 30 days of purchase.",
    source: "Refund Policy.pdf",
    page: 4,
  },
];

export default function ChatPanel() {
  return (
    <main className="flex min-w-0 flex-1 flex-col bg-zinc-50">
      <header className="flex h-16 items-center justify-between border-b border-zinc-200 bg-white px-8">
        <div>
          <h1 className="font-semibold text-zinc-900">Document assistant</h1>
          <p className="text-xs text-zinc-500">
            Ask questions about your uploaded documents
          </p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
          3 documents
        </span>
      </header>

      <section className="flex flex-1 flex-col overflow-y-auto px-6 py-10">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8">
          <div className="text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Chat with your documents
            </h2>
            <p className="mt-2 text-sm text-zinc-500">
              Answers should be grounded in your uploaded sources.
            </p>
          </div>

          {messages.map((message, index) => (
            <div
              key={index}
              className={`flex ${
                message.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-5 py-4 ${
                  message.role === "user"
                    ? "bg-indigo-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-800 shadow-sm"
                }`}
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-60">
                  {message.role === "user" ? "You" : "ViralLens"}
                </p>
                <p className="text-sm leading-7">{message.content}</p>

                {message.role === "assistant" && (
                  <div className="mt-4 border-t border-zinc-100 pt-3">
                    <p className="text-xs font-semibold text-zinc-500">
                      Source
                    </p>
                    <p className="mt-1 text-xs text-indigo-600">
                      {message.source} · Page {message.page}
                    </p>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-zinc-200 bg-white px-6 py-5">
        <form className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl border border-zinc-300 bg-white p-2 shadow-sm">
          <input
            type="text"
            placeholder="Ask a question about your documents..."
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-zinc-800 outline-none placeholder:text-zinc-400"
            disabled
          />
          <button
            type="button"
            disabled
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white opacity-50"
          >
            Send
          </button>
        </form>
        <p className="mt-3 text-center text-xs text-zinc-400">
          Answers are intended to be based only on your uploaded documents.
        </p>
      </footer>
    </main>
  );
}
