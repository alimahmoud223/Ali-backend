import { Pinecone } from "@pinecone-database/pinecone";
import { pineconeConfig } from "../config/pinecone.config.js";
import { aiConfig } from "../config/ai.config.js";

const pinecone = new Pinecone({
  apiKey: pineconeConfig.apiKey,
});

const getNamespace = () => {
  return pinecone
    .index(pineconeConfig.indexName)
    .namespace(pineconeConfig.namespace);
};

const isValidMetadataValue = (value) => {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    (Array.isArray(value) && value.every((item) => typeof item === "string"))
  );
};

const sanitizeMetadata = (metadata = {}) => {
  const sanitized = {};

  Object.entries(metadata).forEach(([key, value]) => {
    if (value === null || value === undefined || value === "") {
      return;
    }

    if (isValidMetadataValue(value)) {
      sanitized[key] = value;
    }
  });

  return sanitized;
};

const validateVector = (values) => {
  if (!Array.isArray(values)) {
    throw new Error("Vector values must be an array");
  }

  if (values.length !== aiConfig.embeddingDimensions) {
    throw new Error(
      `Vector dimensions mismatch. Expected ${aiConfig.embeddingDimensions}, received ${values.length}`
    );
  }

  if (!values.every((item) => typeof item === "number")) {
    throw new Error("Vector values must contain numbers only");
  }
};

export const upsertAiVectors = async (vectors) => {
  if (!Array.isArray(vectors) || vectors.length === 0) {
    throw new Error("vectors must be a non-empty array");
  }

  const preparedVectors = vectors.map((vector) => {
    if (!vector.id) {
      throw new Error("Each vector must have an id");
    }

    validateVector(vector.values);

    return {
      id: vector.id,
      values: vector.values,
      metadata: sanitizeMetadata(vector.metadata),
    };
  });

  const namespace = getNamespace();

  await namespace.upsert(preparedVectors);

  return {
    count: preparedVectors.length,
  };
};

export const queryAiVectors = async ({
  vector,
  topK = 5,
  filter,
  includeMetadata = true,
}) => {
  validateVector(vector);

  const namespace = getNamespace();

  const result = await namespace.query({
    vector,
    topK,
    filter,
    includeMetadata,
  });

  return result;
};

export const deleteAiVector = async (id) => {
  if (!id) {
    throw new Error("id is required");
  }

  const namespace = getNamespace();

  await namespace.deleteOne(id);

  return {
    id,
  };
};

export const deleteAiVectors = async (ids) => {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new Error("ids must be a non-empty array");
  }

  const namespace = getNamespace();

  await namespace.deleteMany(ids);

  return {
    count: ids.length,
  };
};
