import axios from "axios";
import { aiConfig, itiEndpoints } from "../config/ai.config.js";

const itiClient = axios.create({
  timeout: 60000,
  headers: {
    Authorization: `Bearer ${aiConfig.apiKey}`,
    "Content-Type": "application/json",
  },
});

const isNumberArray = (value) => {
  return Array.isArray(value) && value.every((item) => typeof item === "number");
};

const extractVector = (item) => {
  if (isNumberArray(item)) {
    return item;
  }

  if (item && typeof item === "object") {
    if (isNumberArray(item.embedding)) return item.embedding;
    if (isNumberArray(item.vector)) return item.vector;
    if (isNumberArray(item.values)) return item.values;
  }

  return null;
};

const extractEmbeddingVectors = (data) => {
  const possibleLists = [
    data?.embeddings,
    data?.data,
    data?.vectors,
    data?.results,
    data?.output?.embeddings,
  ];

  for (const list of possibleLists) {
    if (!Array.isArray(list)) continue;

    if (isNumberArray(list)) {
      return [list];
    }

    const vectors = list.map(extractVector).filter(Boolean);

    if (vectors.length > 0) {
      return vectors;
    }
  }

  const singleVector = extractVector(data);

  if (singleVector) {
    return [singleVector];
  }

  throw new Error("Unexpected ITI embedding response shape");
};

const validateEmbeddings = (embeddings, expectedCount) => {
  if (!Array.isArray(embeddings) || embeddings.length !== expectedCount) {
    throw new Error(
      `Embedding count mismatch. Expected ${expectedCount}, received ${embeddings?.length || 0}`
    );
  }

  embeddings.forEach((embedding, index) => {
    if (!isNumberArray(embedding)) {
      throw new Error(`Embedding at index ${index} is not a number array`);
    }

    if (embedding.length !== aiConfig.embeddingDimensions) {
      throw new Error(
        `Embedding dimensions mismatch. Expected ${aiConfig.embeddingDimensions}, received ${embedding.length}`
      );
    }
  });
};

export const createEmbeddings = async (
  texts,
  inputType = "search_document"
) => {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error("texts must be a non-empty array");
  }

  const cleanedTexts = texts.map((text) => {
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("Each text must be a non-empty string");
    }

    return text.trim();
  });

  const payload = {
    model_id: aiConfig.embeddingModel,
    texts: cleanedTexts,
    input_type: inputType,
  };

  const { data } = await itiClient.post(itiEndpoints.embed, payload);

  const embeddings = extractEmbeddingVectors(data);

  validateEmbeddings(embeddings, cleanedTexts.length);

  return embeddings;
};

export const createEmbedding = async (
  text,
  inputType = "search_document"
) => {
  const [embedding] = await createEmbeddings([text], inputType);
  return embedding;
};

const extractChatText = (data) => {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (typeof data?.message === "string" && data.message.trim()) {
    return data.message.trim();
  }

  if (typeof data?.content === "string" && data.content.trim()) {
    return data.content.trim();
  }

  if (typeof data?.choices?.[0]?.message?.content === "string") {
    return data.choices[0].message.content.trim();
  }

  throw new Error("Unexpected ITI chat response shape");
};

const normalizeMessagesForIti = (messages) => {
  const systemMessages = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .filter(Boolean);

  const normalMessages = messages.filter(
    (message) => message.role !== "system"
  );

  if (systemMessages.length === 0) {
    return normalMessages;
  }

  const systemText = systemMessages.join("\n\n");

  if (normalMessages.length === 0) {
    return [
      {
        role: "user",
        content: systemText,
      },
    ];
  }

  const [firstMessage, ...restMessages] = normalMessages;

  return [
    {
      ...firstMessage,
      content: `${systemText}\n\n${firstMessage.content}`,
    },
    ...restMessages,
  ];
};

export const createChatCompletion = async ({
  messages,
  temperature = 0.2,
  maxTokens = 800,
}) => {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("messages must be a non-empty array");
  }

  const payload = {
    model_id: aiConfig.chatModel,
    messages: normalizeMessagesForIti(messages),
    temperature,
    max_tokens: maxTokens,
  };

  const { data } = await itiClient.post(itiEndpoints.chat, payload);

  return {
    text: extractChatText(data),
    raw: data,
  };
};