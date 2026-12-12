import assert from "node:assert/strict";
import { test } from "node:test";
import { cosineSimilarity, isOverviewQuestion, rankChunks, selectOverviewChunks } from "../retrieval";

test("cosine similarity ranks matching embeddings", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1], [1, 0]), null);
});

test("retrieval ignores malformed vectors and applies top-k", () => {
  const ranked = rankChunks(
    [
      { id: "match", chunkIndex: 0, pageStart: 1, pageEnd: 1, content: "match", embedding: [1, 0] },
      { id: "wrong-dimension", chunkIndex: 1, pageStart: 2, pageEnd: 2, content: "skip", embedding: [1] },
      { id: "malformed", chunkIndex: 2, pageStart: 3, pageEnd: 3, content: "skip", embedding: [1, "bad"] },
      { id: "other", chunkIndex: 3, pageStart: 4, pageEnd: 4, content: "other", embedding: [0, 1] },
    ],
    [1, 0],
    1,
  );

  assert.deepEqual(ranked.map((chunk) => chunk.id), ["match"]);
});


test("overview questions select representative embedded chunks", () => {
  assert.equal(isOverviewQuestion("tell me about this doc"), true);
  const chunks = Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    chunkIndex: index,
    pageStart: index + 1,
    pageEnd: index + 1,
    content: `chunk ${index}`,
    embedding: [1, 0],
  }));
  const selected = selectOverviewChunks(chunks, [1, 0], 5);
  assert.equal(selected.length, 5);
  assert.deepEqual(selected.map((chunk) => chunk.chunkIndex).sort((a, b) => a - b), [0, 1, 2, 3, 5]);
});
