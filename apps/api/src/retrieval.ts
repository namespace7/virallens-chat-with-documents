export type ChunkForRetrieval = {
  id: string;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  content: string;
  embedding: unknown;
};

export type RetrievedChunk = Omit<ChunkForRetrieval, "embedding"> & {
  score: number;
};

export function asEmbedding(value: unknown): number[] | null {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((item) => typeof item === "number" && Number.isFinite(item))
  ) {
    return null;
  }

  return value;
}

export function cosineSimilarity(left: number[], right: number[]): number | null {
  if (left.length === 0 || left.length !== right.length) {
    return null;
  }

  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftMagnitude += left[index] * left[index];
    rightMagnitude += right[index] * right[index];
  }

  if (leftMagnitude === 0 || rightMagnitude === 0) {
    return null;
  }

  const score = dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
  return Number.isFinite(score) ? score : null;
}

export function rankChunks(
  chunks: ChunkForRetrieval[],
  queryEmbedding: number[],
  topK: number,
): RetrievedChunk[] {
  return chunks
    .flatMap((chunk) => {
      const embedding = asEmbedding(chunk.embedding);
      if (!embedding) {
        return [];
      }

      const score = cosineSimilarity(queryEmbedding, embedding);
      return score === null ? [] : [{ ...chunk, score }];
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.max(1, topK))
    .map(({ embedding: _embedding, ...chunk }) => chunk);
}

export function normalizeEvidenceText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function isOverviewQuestion(question: string): boolean {
  const normalized = normalizeEvidenceText(question).toLowerCase();
  return (
    /\b(tell|describe|explain)\b.*\b(this|the)\b.*\b(doc|document|pdf|file)\b/.test(normalized) ||
    /\b(give|provide)\b.*\b(summary|overview)\b/.test(normalized) ||
    /\bwhat\s+(is|are)\s+(this|the)\s+(doc|document|pdf|file)\b/.test(normalized) ||
    /\bwhat does\s+(this|the)\s+(doc|document|pdf|file)\b/.test(normalized)
  );
}

/**
 * Broad overview questions have little lexical/semantic query signal. For
 * those questions only, select a small representative spread from the
 * already embedded active version. The answer model still receives only
 * document evidence and must cite or abstain; specific questions retain the
 * normal similarity threshold.
 */
export function selectOverviewChunks(
  chunks: ChunkForRetrieval[],
  queryEmbedding: number[],
  topK: number,
): RetrievedChunk[] {
  const ranked = rankChunks(chunks, queryEmbedding, chunks.length);
  if (ranked.length <= topK) {
    return ranked;
  }

  const byPosition = [...ranked].sort((left, right) => left.chunkIndex - right.chunkIndex);
  const selected: RetrievedChunk[] = [];
  const add = (chunk: RetrievedChunk | undefined) => {
    if (chunk && !selected.some((item) => item.id === chunk.id)) {
      selected.push(chunk);
    }
  };

  add(byPosition[0]);
  add(byPosition[Math.floor((byPosition.length - 1) / 2)]);
  add(byPosition.at(-1));
  for (const chunk of ranked) {
    add(chunk);
    if (selected.length >= topK) {
      break;
    }
  }

  return selected.slice(0, topK);
}
