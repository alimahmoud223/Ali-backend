import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns/promises";

const PORT = process.env.PORT || 3000;

const mongoUri = process.env.MONGO_URI;

if (!mongoUri) {
  throw new Error("MONGO_URI is required");
}

if (mongoUri.startsWith("mongodb+srv://")) {
  const mongoSrvRecord = `_mongodb._tcp.${new URL(mongoUri).hostname}`;
  try {
    await dns.resolveSrv(mongoSrvRecord);
  } catch (error) {
    console.warn(
      `System DNS could not resolve MongoDB SRV records (${error.code}); using fallback DNS.`,
    );
    dns.setServers(["8.8.8.8", "8.8.4.4"]);
  }
}

// Importing app.js creates the connect-mongo session store, which starts a
// MongoDB client immediately. Keep it after DNS has been configured.
await import("./src/config/passport.js");
const { default: app } = await import("./src/app.js");

try {
  await mongoose.connect(mongoUri);
  console.log("DB connected");
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
} catch (error) {
  console.error("DB connection failed:", error.message);
  process.exit(1);
}
