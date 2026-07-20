import { pipeline } from "@huggingface/transformers";
import { aiConfig } from "../config/ai.config.js";

let extractorPromise = null;

const getExtractor = async () => {
  if (!extractorPromise) {
    extractorPromise = pipeline(
      "feature-extraction",
      aiConfig.embeddingModel
    );
  }

  return extractorPromise;
};

const validateText = (text) => {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("text must be a non-empty string");
  }

  return text.trim();
};

const validateEmbedding = (embedding) => {
  if (!Array.isArray(embedding)) {
    throw new Error("Embedding must be an array");
  }

  if (embedding.length !== aiConfig.embeddingDimensions) {
    throw new Error(
      `Embedding dimensions mismatch. Expected ${aiConfig.embeddingDimensions}, received ${embedding.length}`
    );
  }

  if (!embedding.every((item) => typeof item === "number")) {
    throw new Error("Embedding must contain numbers only");
  }
};

export const createLocalEmbedding = async (text) => {
  const cleanedText = validateText(text);
  const extractor = await getExtractor();

  const output = await extractor(cleanedText, {
    pooling: "mean",
    normalize: true,
  });

  const embedding = Array.from(output.data);

  validateEmbedding(embedding);

  return embedding;
};

export const createLocalEmbeddings = async (texts) => {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error("texts must be a non-empty array");
  }

  const embeddings = [];

  for (const text of texts) {
    const embedding = await createLocalEmbedding(text);
    embeddings.push(embedding);
  }

  return embeddings;
};
