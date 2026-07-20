import { aiConfig } from "../config/ai.config.js";
import {
  createEmbedding as createItiEmbedding,
  createEmbeddings as createItiEmbeddings,
} from "./itiProvider.service.js";
import {
  createLocalEmbedding,
  createLocalEmbeddings,
} from "./localEmbeddingProvider.service.js";

export const createEmbedding = async (
  text,
  inputType = "search_document"
) => {
  if (aiConfig.embeddingProvider === "local") {
    return createLocalEmbedding(text);
  }

  return createItiEmbedding(text, inputType);
};

export const createEmbeddings = async (
  texts,
  inputType = "search_document"
) => {
  if (aiConfig.embeddingProvider === "local") {
    return createLocalEmbeddings(texts);
  }

  return createItiEmbeddings(texts, inputType);
};
