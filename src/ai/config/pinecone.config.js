const getRequiredEnv = (key) => {
  const value = process.env[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
};

export const pineconeConfig = {
  apiKey: getRequiredEnv("PINECONE_API_KEY"),
  indexName: getRequiredEnv("PINECONE_INDEX_NAME"),
  namespace: process.env.PINECONE_NAMESPACE || "products-restaurants",
};
