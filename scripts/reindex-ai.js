import "dotenv/config";
import mongoose from "mongoose";

import { reindexAllAiData } from "../src/ai/indexing/ragIndexing.service.js";

const connectToDatabase = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("Missing required environment variable: MONGO_URI");
  }

  await mongoose.connect(process.env.MONGO_URI);

  console.log("MongoDB connected");
};

const run = async () => {
  console.log("Starting SmartBite AI reindex...");

  await connectToDatabase();

  const result = await reindexAllAiData();

  console.log("AI reindex completed");
  console.log(JSON.stringify(result, null, 2));
};

run()
  .catch((error) => {
    console.error("AI reindex failed");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
    console.log("MongoDB disconnected");
  });
