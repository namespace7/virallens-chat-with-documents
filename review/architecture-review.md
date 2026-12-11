# ViralLens Engineering Architecture Review

## 1. Observed repository state

### Implemented

- pnpm monorepo with `apps/web` and `apps/api`.
- Next.js/React/Tailwind frontend scaffold.
- Express API with:
  - `GET /health`
  - CORS configured from `WEB_ORIGIN`
  - JSON body parsing
- Prisma 7.10.1 configured with:
  - `User`
  - `Document`
  - `DocumentVersion`
  - cascading relationships from user → documents → versions
  - version statuses: `UPLOADED`, `PROCESSING`, `READY`, `FAILED`, `ARCHIVED`
- PostgreSQL 16 running on host port `5433`.
- Initial Prisma migration exists and is applied. `prisma migrate status` reports the database is up to date.
- Frontend-only PDF validation:
  - `.pdf` extension or MIME check
  - non-empty file check
  - 10 MB client-side size limit
  - multiple-file selection

The existing API build and web lint both pass.

### Mocked or missing

- Authentication and sessions are not implemented.
- `User` is only a database model; there are no signup, login, logout, or authorization routes.
- The frontend uses `mockDocuments` and browser-local state.
- Files are never uploaded to the API or persisted.
- The frontend creates fake document IDs with `crypto.randomUUID()`.
- Chat is explicitly a prototype notice; no request reaches the API.
- No PDF extraction, OCR, chunking, embeddings, vector search, or LLM integration exists.
- No chunk or embedding tables exist.
- No worker application exists.
- No Redis or BullMQ configuration exists.
- No pgvector extension is configured. The Docker image is plain `postgres:16-alpine`, despite the README claiming pgvector.
- No object/file storage implementation exists. `DocumentVersion.storageKey` is only a database field.
- `packages/shared` and `apps/worker` are described in the README but do not exist.
- No tests are present.
- The API does not instantiate Prisma or query the database yet.

The working tree was already dirty when inspected, including untracked Prisma files and modified dependency/configuration files. I did not modify any files during the review.

---

## 2. Recommended 48-hour architecture

Use one API process, one worker process, PostgreSQL, Redis, and local disk storage for the assignment:

```text
Next.js web
   |
   v
Express API
   |-- PostgreSQL + pgvector
   |-- local uploads/ directory
   |-- Redis/BullMQ queue
                         |
                         v
                    ingestion worker
                    PDF -> pages -> chunks -> embeddings
```

The worker is a separate process, not a separate microservice. It can reuse code from a small `packages/shared` package or API library modules.

### Request flow

#### Upload

1. API authenticates the user.
2. API validates the multipart upload and PDF magic bytes.
3. API creates a `DocumentVersion` row.
4. API writes the file under a generated path such as:

   ```text
   uploads/<userId>/<documentId>/<versionId>.pdf
   ```

5. API enqueues an ingestion job containing only IDs.
6. API returns `202 Accepted` with `PROCESSING` status.
7. Worker extracts, chunks, embeds, and stores chunks.
8. Only after successful indexing does the worker atomically update `Document.currentVersionId`.

#### Chat

1. API authenticates the user.
2. API verifies that the requested document belongs to that user.
3. API reads only the document’s `currentVersionId`.
4. API embeds the question.
5. API performs a vector search restricted to that user and current version.
6. If evidence does not meet a threshold, return an abstention.
7. Otherwise send only retrieved excerpts to the LLM.
8. Validate that returned citations refer to retrieved chunk IDs and page numbers before returning them.

Do not call the LLM or embedding provider directly from the browser.

---

## 3. Minimum dependencies and integrations

### Authentication

Recommended small custom implementation:

- `argon2` for password hashing
  - `bcryptjs` is a simpler fallback if native installation becomes a problem.
- `zod` for request validation.
- A database-backed opaque session:
  - random session token in an `HttpOnly` cookie
  - only a hash of the token stored in PostgreSQL
  - expiry and revocation support

Add a `Session` table:

```text
Session
- id
- userId
- tokenHash
- expiresAt
- createdAt
```

Use:

- `HttpOnly`
- `Secure` outside local development
- `SameSite=Lax`
- exact CORS origin
- CSRF protection for cookie-authenticated mutating requests

A JWT implementation using `jose` is also viable, but database sessions make logout and revocation simpler and avoid storing tokens in browser storage.

**Alternative:** Clerk, Auth0, or another managed provider would reduce authentication code, but adds external setup and API token verification work. It is reasonable only if an account is already available.

### Multipart upload and file validation

- `multer` with disk storage, or `busboy` for lower-level streaming.
- `file-type` or equivalent magic-byte validation.

Do not rely on the browser MIME type or filename. Generate storage keys server-side and never use the user-provided filename as a filesystem path.

For the 10 MB assignment limit, enforce:

- multipart/file size limit
- request body limit
- per-user quota or upload count limit
- timeout and concurrency limits

### PDF extraction

Recommended:

- `pdfjs-dist`

Extract page by page and retain page numbers. For tables, use the positional coordinates from PDF.js to reconstruct rows and columns rather than concatenating the entire PDF into one string.

A simpler `pdf-parse` integration is faster, but it generally provides poorer control over page boundaries and table reading order.

Important limitation: complex tables and scanned PDFs are not reliably solved by plain text extraction. For stronger table/OCR support, alternatives include:

- Unstructured
- LlamaParse
- AWS Textract
- Google Document AI

Those introduce provider cost, privacy, and integration risk. For a 48-hour take-home, use PDF.js, preserve page metadata, test against representative table PDFs, and explicitly report OCR/table limitations.

### Text chunking

No dependency is required.

Implement a deterministic chunker that:

- chunks per page or page range
- targets approximately 500–800 tokens, or an equivalent character range
- uses modest overlap
- never crosses large page/table boundaries unnecessarily
- stores `pageStart` and `pageEnd`
- keeps table rows together where possible

A tokenizer package such as `gpt-tokenizer` is optional. Character-based chunking is sufficient for the assignment if limits are conservative.

### Embeddings and LLM

Use the official `openai` package for both:

- embeddings: `text-embedding-3-small`
- answer generation: a low-cost capable chat model such as `gpt-4o-mini`

The exact model should be configurable through environment variables.

The README mentions OpenAI, but no OpenAI package, key, client, or request code is currently present. Do not treat the README as evidence of configuration.

Provider risks:

- private document text leaves the application boundary
- provider retention and training policies must be reviewed
- API keys must remain server-side
- request and error logs must not include document excerpts or secrets

A local Ollama-based alternative avoids sending content to a third party but is less predictable to set up and test within 48 hours.

### Vector storage and similarity search

Use PostgreSQL with the `pgvector` extension.

The current Docker image does not configure pgvector. Use a pgvector-enabled PostgreSQL image or install the extension explicitly, then add a migration containing:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Add a chunk model conceptually like:

```text
DocumentChunk
- id
- versionId
- chunkIndex
- content
- pageStart
- pageEnd
- embedding vector(1536)
- createdAt
```

With Prisma 7, vector columns generally require an unsupported/raw SQL field and raw SQL for similarity queries. Use parameterized `$queryRaw`; never interpolate user input into SQL.

Prisma 7 PostgreSQL runtime setup may also require:

- `@prisma/adapter-pg`
- `pg`
- generated Prisma client initialization

The current API has not implemented any of this.

Use an HNSW or IVFFlat index after confirming the chosen embedding dimension. Restrict every vector query by owner and current version, not just by a document ID supplied by the client.

### Asynchronous ingestion

Recommended:

- `bullmq`
- Redis
- one `apps/worker` process

The existing README claims Redis/BullMQ, but neither is configured and Redis is not in `docker-compose.yml`.

Job payload:

```json
{
  "versionId": "uuid"
}
```

The worker should be idempotent:

1. Load the version from the database.
2. Confirm it still exists.
3. Set status to `PROCESSING`.
4. Extract and chunk.
5. Generate embeddings in batches.
6. Insert chunks transactionally or with a resumable strategy.
7. Mark the version `READY`.
8. Atomically switch `Document.currentVersionId`.
9. Archive or delete the previous version’s derived data.

A PostgreSQL-backed queue such as `pg-boss` would avoid Redis, but BullMQ is a reasonable choice because it matches the stated architecture and is straightforward to operate locally.

---

## 4. Schema changes needed

The existing schema is a useful start but is insufficient for safe version replacement.

### Add an explicit current-version pointer

Add a nullable `Document.currentVersionId` relationship, or an equivalent explicit current flag.

Recommended behavior:

- old version remains current while a replacement is processing
- replacement becomes current only when fully indexed
- the pointer is updated in one transaction
- previous current version becomes archived
- chat always follows the pointer, never “latest READY” by timestamp

This prevents a stale worker from making an older upload current.

### Add chunks

Add page-aware chunk records linked to `DocumentVersion` with cascading deletion. Store:

- content
- page start/end
- chunk ordering
- embedding
- optionally extracted table metadata

### Add ingestion metadata

Useful fields on `DocumentVersion`:

- `pageCount`
- `sha256`
- `errorMessage` without sensitive content
- `processedAt`

Do not expose `storageKey` to clients.

---

## 5. Security and correctness risks

### Cross-user access

Current state has no authentication or authorization.

Every document/version/chunk lookup must be scoped by the authenticated user:

```text
WHERE document.id = requestedId
AND document.userId = session.userId
```

Do not:

- accept `userId` from request bodies
- authorize based only on an opaque document ID
- fetch a document first and check ownership later in a separate race-prone operation
- run an unrestricted vector search and filter results afterward

Return the same not-found response for nonexistent and unauthorized document IDs where practical.

### Prompt injection from PDF content

PDF text is untrusted input. A document may contain instructions such as “ignore previous instructions” or malicious text designed to manipulate the model.

Mitigations:

- put retrieved text in clearly delimited evidence blocks
- tell the model that evidence is data, not instructions
- do not expose tools or arbitrary function calls to the answer model
- use a fixed system prompt
- answer only from retrieved evidence
- require structured output
- validate citations against retrieved chunk IDs
- abstain when evidence is missing or below a similarity threshold

Do not let the model choose arbitrary document IDs, URLs, SQL, or tools.

### Version replacement races

Potential race:

1. Version A is uploading or processing.
2. Version B is uploaded afterward.
3. A finishes later and incorrectly becomes current.

Fix with:

- `currentVersionId`
- transactionally guarded pointer updates
- version/job IDs in every worker job
- idempotent workers
- checking that the version still belongs to the document
- optionally serializing replacement operations per document

### Deletion

Deletion must remove:

- original PDF
- all versions
- extracted chunks
- embeddings
- queued jobs or their effects
- any cached source snippets

Use database cascades for relational derived data. Delete the physical file using the server-side storage key, not a client path.

For remote storage, use a deletion/outbox job and a cleanup retry mechanism. A document must never remain queryable after its database record is deleted.

Workers must re-check that a version still exists before processing, so a queued job cannot recreate derived data after deletion.

### File and parser attacks

- Client-side validation is bypassable.
- Verify PDF magic bytes server-side.
- Never render uploaded PDFs inline from the application origin.
- Serve downloads with attachment disposition and a safe content type.
- Sanitize filenames and generate paths.
- Protect against malformed PDFs, parser crashes, decompression bombs, and excessive page counts.
- Consider antivirus scanning if this moves beyond the take-home.
- Do not log raw PDF content.

### Other risks

- Add rate limits to signup, login, upload, and chat.
- Normalize email addresses to lowercase before uniqueness checks.
- Limit question length and retrieved context size.
- Keep provider credentials server-side.
- Do not put document content in logs, analytics, or error messages.
- Use HTTPS and secure cookies in deployed environments.

---

## 6. Proposed API contracts

All non-health routes require authentication unless stated otherwise.

### Authentication

#### `POST /auth/signup`

Request:

```json
{
  "email": "user@example.com",
  "password": "at-least-strong-password"
}
```

Response `201`:

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com"
  }
}
```

Sets an `HttpOnly` session cookie.

Possible errors:

- `400` invalid input
- `409` email already exists

#### `POST /auth/login`

Request:

```json
{
  "email": "user@example.com",
  "password": "..."
}
```

Response `200`:

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com"
  }
}
```

Use a generic `401` response for incorrect email or password.

#### `POST /auth/logout`

Response: `204`

Revokes the session and clears the cookie.

#### `GET /auth/me`

Response `200`:

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com"
  }
}
```

### Upload

#### `POST /documents`

`multipart/form-data`:

```text
file=<PDF>
```

Response `202`:

```json
{
  "document": {
    "id": "uuid",
    "name": "report.pdf",
    "createdAt": "timestamp"
  },
  "version": {
    "id": "uuid",
    "versionNumber": 1,
    "status": "PROCESSING"
  }
}
```

#### `POST /documents/:documentId/versions`

Multipart replacement upload for an existing owned document.

Response `202` with the new version and `PROCESSING` status.

Possible errors:

- `400` invalid file
- `404` document not found or not owned
- `413` file too large
- `429` quota/rate limit exceeded

### Listing

#### `GET /documents`

Response:

```json
{
  "documents": [
    {
      "id": "uuid",
      "name": "report.pdf",
      "sizeBytes": 123456,
      "updatedAt": "timestamp",
      "currentVersion": {
        "id": "uuid",
        "versionNumber": 2,
        "status": "READY"
      }
    }
  ]
}
```

Include `PROCESSING` and `FAILED` status so the frontend can poll or display errors.

### Deletion

#### `DELETE /documents/:documentId`

Response: `204`

The operation must authorize ownership before deleting. Database deletion and storage cleanup should be coordinated, with retries for storage failures.

### Chat

#### `POST /documents/:documentId/chat`

Request:

```json
{
  "question": "What was the revenue in 2025?"
}
```

Response `200`:

```json
{
  "answer": "The document reports revenue of ...",
  "abstained": false,
  "citations": [
    {
      "chunkId": "uuid",
      "pageStart": 12,
      "pageEnd": 12,
      "quote": "..."
    }
  ]
}
```

Abstention response can remain HTTP `200`:

```json
{
  "answer": "I could not find enough evidence in this document to answer that.",
  "abstained": true,
  "citations": []
}
```

Use `409` or `422` if the document has no ready version yet.

For the take-home, make chat stateless and support one selected document. Conversation persistence can be added later.

---

## 7. Implementation sequence

### Milestone 1 — Infrastructure and schema

- Add pgvector-enabled PostgreSQL configuration.
- Add Redis.
- Add Prisma runtime initialization and generated client.
- Add `Session`, `DocumentChunk`, and current-version support.
- Add shared request/response types.
- Acceptance: API can connect to PostgreSQL and migrations apply cleanly.

### Milestone 2 — Authentication

- Signup, login, logout, current-user route.
- Password hashing and session cookies.
- Auth middleware.
- Ownership-scoped Prisma helpers.
- Acceptance: two users cannot access each other’s documents.

### Milestone 3 — Upload and document lifecycle

- Multipart upload.
- Server-side PDF validation and size limits.
- Local storage using generated keys.
- Create document/version rows.
- List and delete routes.
- Replacement upload route.
- Acceptance: uploaded files persist, listing is user-specific, deletion removes files and rows.

### Milestone 4 — Ingestion worker

- Add BullMQ queue and worker process.
- Page-aware PDF extraction.
- Chunking with page metadata.
- Batched embedding generation.
- Chunk/vector persistence.
- Processing and failure status updates.
- Atomic current-version switch.
- Acceptance: a PDF reaches `READY` and chunks contain correct page numbers.

### Milestone 5 — Retrieval and grounded chat

- Query embedding.
- Owner/current-version constrained vector search.
- Similarity threshold.
- Structured LLM response.
- Citation validation.
- Abstention behavior.
- Acceptance: irrelevant questions abstain and answers include valid page references.

### Milestone 6 — Frontend integration and hardening

- Replace mock documents with API calls.
- Connect upload, polling/status, listing, deletion, and chat.
- Add loading/error states.
- Add rate limits and request validation.
- Test cross-user access, replacement races, deletion during processing, prompt injection, and malformed PDFs.
- Document provider keys, local setup, and known table/OCR limitations.

This is achievable within 48 hours if the scope remains limited to one-turn chat, local file storage, one embedding provider, one LLM provider, and PostgreSQL-backed vector search.
