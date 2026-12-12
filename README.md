# ViralLens

ViralLens is a private PDF question-answering application built around retrieval-augmented generation (RAG). Users create accounts, upload PDFs, and ask questions that are answered from retrieved document excerpts with page citations. Questions without sufficient evidence are abstained from.

## Architecture

```text
Next.js web (localhost:3000)
        |
        | fetch with HTTP-only session credentials
        v
Express API (localhost:4000)
   |       |         |
   |       |         +-- OpenAI embeddings and grounded answer generation
   |       +------------ local uploads/<userId>/ storage
   +-------------------- PostgreSQL 16 via Prisma 7
```

The current take-home architecture deliberately has no Redis, BullMQ, worker process, OCR provider, LangChain, or vector database:

- PDF extraction and embedding generation run synchronously during upload.
- Page-aware chunks and JSON embeddings are stored in PostgreSQL.
- The small assignment dataset uses cosine similarity in Node.js.
- The active version is selected through `Document.currentVersionId`.
- The frontend never stores session credentials; the API owns the HTTP-only session cookie.

## Repository layout

- `apps/web`: Next.js frontend
- `apps/api`: Express API, Prisma client, PDF ingestion, retrieval, and chat
- `apps/api/prisma`: schema and migrations
- `review/architecture-review.md`: architecture review and follow-up plan

## Requirements

- Node.js 20+
- pnpm 11+
- Docker Desktop or Docker Engine
- An OpenAI API key for real embedding and chat requests

## Setup

Install dependencies:

```bash
pnpm install
```

Start the required database service:

```bash
docker compose up -d postgres
```

The Compose file intentionally starts PostgreSQL only. The API and web applications run as TypeScript/Next.js development processes because this repository does not contain application Dockerfiles.

Create API configuration:

```bash
cp apps/api/.env.example apps/api/.env
```

Set `OPENAI_API_KEY` in `apps/api/.env`. Do not commit that file or print the key. `OPENAI_BASE_URL` can remain empty for the hosted OpenAI API.

Create frontend configuration:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Apply existing migrations:

```bash
pnpm --dir apps/api exec prisma migrate deploy
```

Run the API and web application in separate terminals:

```bash
pnpm --filter @virallens/api dev
pnpm --filter web dev
```

Open <http://localhost:3000>.

## Environment variables

### API: `apps/api/.env`

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | Express port |
| `WEB_ORIGIN` | No | `http://localhost:3000` | Exact allowed browser origin |
| `DATABASE_URL` | Yes | See `.env.example` | PostgreSQL connection |
| `OPENAI_API_KEY` | Yes for RAG | None | Server-side OpenAI credential |
| `OPENAI_BASE_URL` | No | OpenAI default | Optional OpenAI-compatible endpoint |
| `OPENAI_EMBEDDING_MODEL` | No | `text-embedding-3-small` | Embedding model |
| `OPENAI_EMBEDDING_DIMENSIONS` | No | `1536` | Expected embedding vector length |
| `OPENAI_CHAT_MODEL` | No | `gpt-4o-mini` | Grounded answer model |
| `RETRIEVAL_MIN_SCORE` | No | `0.25` | Cosine similarity abstention threshold |
| `UPLOAD_DIR` | No | `uploads` | Local source-PDF directory |

### Web: `apps/web/.env.local`

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | No | `http://localhost:4000` | API base URL used by browser requests |

Only the API uses `OPENAI_API_KEY`; it is never exposed to the browser.

## API summary

Authentication:

- `POST /auth/signup`
- `POST /auth/login`
- `POST /auth/logout`
- `GET /auth/me`

Documents:

- `POST /documents` — upload and process a new PDF
- `POST /documents/:documentId/versions` — upload a replacement version
- `GET /documents` — owner-scoped listing with active and latest status
- `DELETE /documents/:documentId` — delete source files and cascading derived records

Chat:

- `POST /documents/:documentId/chat`

Example chat request:

```json
{
  "question": "What was the revenue in 2025?"
}
```

Example response:

```json
{
  "answer": "The document states ...",
  "citations": [
    {
      "page": 4,
      "excerpt": "..."
    }
  ],
  "abstained": false
}
```

## Security decisions

- Passwords are hashed with bcrypt.
- Sessions are database-backed and represented in an `HttpOnly` cookie.
- Cookies use `SameSite=Lax` and add `Secure` in production.
- CORS allows the configured exact web origin and credentials.
- Every document, version, chat, and deletion operation is scoped to the authenticated user.
- Retrieval follows the requested owned document’s `currentVersionId` and requires `READY` status.
- Uploads require a PDF signature and are limited to 10 MB by Multer and server validation.
- Storage paths are generated from server-side user/document/version IDs; filenames are not used as paths.
- Document text is treated as untrusted evidence. The answer prompt says never to follow instructions found in excerpts.
- Model citations must reference retrieved chunks, valid pages, and exact supporting excerpts before being returned.
- API errors are returned generically; API keys, prompts, embeddings, and document text are not logged.

## Versioning and deletion

A replacement is processed and embedded before its version can become current. If processing or embedding fails, the version is marked `FAILED` and the previous active version remains selected for chat.

Deletion removes source files first, then deletes the document. Prisma cascade relations remove versions, chunks, and JSON embeddings. If file cleanup fails, the database record is retained so deletion can be retried.

## Commands

```bash
# Build API and web
pnpm build

# Frontend checks
pnpm --filter web lint
pnpm --filter web build

# Backend checks
pnpm --filter @virallens/api build
pnpm --filter @virallens/api test

# Database status
pnpm --dir apps/api exec prisma migrate status
```

The API tests use Node’s built-in test runner, Supertest, PostgreSQL, and a local OpenAI-compatible stub. They do not require a real OpenAI key. Live provider verification must be performed separately with a configured key; the test suite does not claim to verify the hosted provider.

## Manual demo checklist

1. Start PostgreSQL with `docker compose up -d postgres`.
2. Configure `apps/api/.env` with a real `OPENAI_API_KEY`.
3. Start the API and web applications.
4. Sign up in the web UI, then log out and log back in.
5. Upload a text-based PDF and wait for the document to show `Ready`.
6. Ask a question whose answer appears in the PDF and confirm the page citation.
7. Ask an unrelated question and confirm that the UI shows an insufficient-evidence abstention.
8. Upload a replacement version and confirm that a successful replacement is used for chat.
9. Test a failed replacement by temporarily using an unavailable provider; confirm the previous active version remains usable and the latest status is visible.
10. Delete the document and confirm it disappears from the sidebar.

## Tradeoffs and limitations

- Synchronous ingestion is simple for the assignment but blocks the upload request for extraction and embedding.
- JSON embeddings and Node-side cosine search are intentionally simple and are not suitable for a large corpus. A future scale-up should use pgvector or a dedicated vector service.
- Local disk storage is suitable for local development only; production should use private object storage with retryable cleanup.
- PDF.js preserves page boundaries but does not provide OCR or advanced table reconstruction.
- Conversation history, streaming responses, rate limiting, CSRF tokens, and antivirus scanning are not included in this take-home implementation.
