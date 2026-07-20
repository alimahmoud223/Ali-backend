const getRequiredEnv = (key) => {
  const value = process.env[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
};

const embeddingDimensions = Number(
  process.env.AI_EMBEDDING_DIMENSIONS || 384
);

if (!Number.isInteger(embeddingDimensions) || embeddingDimensions <= 0) {
  throw new Error("AI_EMBEDDING_DIMENSIONS must be a positive number");
}

export const aiConfig = {
  provider: process.env.AI_PROVIDER || "iti",
  embeddingProvider: process.env.AI_EMBEDDING_PROVIDER || "iti",
  baseUrl: getRequiredEnv("AI_BASE_URL").replace(/\/$/, ""),
  apiKey: getRequiredEnv("AI_API_KEY"),
  chatModel: getRequiredEnv("AI_CHAT_MODEL"),
  embeddingModel: getRequiredEnv("AI_EMBEDDING_MODEL"),
  embeddingDimensions,
};

export const itiEndpoints = {
  chat: `${aiConfig.baseUrl}/student/chat`,
  embed: `${aiConfig.baseUrl}/student/embed`,
};
