export type ChunkForRetrieval = {
  id: string;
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
