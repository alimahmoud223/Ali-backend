import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import session from "express-session";
import MongoStore from "connect-mongo";
import passport from "passport";
import { i18next, i18nMiddleware } from "./config/i18n.js";

import authRoutes from "./routes/auth.route.js";
import orderRoutes from "./routes/order.route.js";
import paymentRoutes from "./routes/payment.route.js";
import webhookRoutes from "./routes/webhook.route.js";
import productRoutes from "./routes/product.route.js";
import cartRoutes from "./routes/cart.route.js";
import notificationRoutes from "./routes/notification.route.js";
import dashboardNotificationRoutes from "./routes/notification.routes.js";
import adminRoutes from "./routes/admin.route.js";
import { appError } from "./utils/appError.js";
import restaurantRoutes from "./routes/restaurant.routes.js";
import aiAssistantRoutes from "./routes/aiAssistant.route.js";
import menuAgentRoutes from "./routes/menuAgent.route.js";
import orderAgentRoutes from "./routes/orderAgent.route.js";
import reviewRoutes from "./routes/review.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import creditsRoutes from "./routes/credits.routes.js";
import {
  generalLimiter,
  authLimiter,
  paymentLimiter,
} from "./middlewares/rateLimiter.middleware.js";
const app = express();
app.use((req, res, next) => {
  // console.log("🔥 HIT:", req.method, req.url);
  next();
});

/* ── CORS ──
   Set CORS_ORIGIN in your .env to a comma-separated list of allowed
   frontend origins, e.g.:
     CORS_ORIGIN=http://localhost:5173,https://smartbite-dashboard.com
   If it's not set, all origins are allowed (so local dev never breaks)
   but a warning is logged — make sure to set it before deploying. */
const allowedOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (allowedOrigins.length === 0) {
  console.warn(
    "⚠️  CORS_ORIGIN is not set — allowing all origins. Set CORS_ORIGIN in production.",
  );
}

app.use(
  cors({
    origin: (origin, callback) => {
      // No Origin header = non-browser request (curl, Postman, server-
      // to-server, the Paymob webhook) — always allow those through.
      if (!origin) return callback(null, true);

      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      // A plain Error here still reached the error handler and returned
      // JSON before (it just wasn't an appError, so it fell into the
      // generic 500 branch with a misleading status/message). Using
      // appError gives it the right status code and a clear message.
      return callback(new appError(`CORS blocked for origin: ${origin}`, 403));
    },
    credentials: true,
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(i18nMiddleware.handle(i18next));

/* ── Rate limiting ──
   General baseline on the whole API, with tighter limits on the
   endpoints most likely to be brute-forced or abused. */
app.use(generalLimiter);

/* ── Session ──
   No insecure hardcoded fallback anymore. In production, a missing
   SESSION_SECRET fails loudly at startup instead of silently signing
   sessions with a guessable string. Locally it still works without
   one so dev setup isn't blocked, but logs a clear warning. */
const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret && process.env.NODE_ENV === "production") {
  throw new Error(
    "SESSION_SECRET is required in production. Set it in your environment/.env file.",
  );
}

if (!sessionSecret) {
  console.warn(
    "⚠️  SESSION_SECRET is not set — using an insecure default for local development only.",
  );
}

app.use(
  session({
    secret:
      sessionSecret || "dev-only-insecure-secret-do-not-use-in-production",
    resave: false,
    saveUninitialized: false,
    // express-session's default MemoryStore is explicitly documented
    // as unsuitable for production (leaks memory, doesn't work across
    // multiple server instances). Sessions are now persisted in
    // MongoDB instead, reusing the same MONGO_URI the app already
    // connects with.
    store: MongoStore.create({
      mongoUrl: process.env.MONGO_URI,
      collectionName: "sessions",
    }),
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production", // HTTPS-only cookie in prod
    },
  }),
);
app.use(passport.initialize());
app.use(passport.session());

// Routes
app.use("/auth", authLimiter, authRoutes);
app.use("/orders", orderRoutes);
app.use("/cart", cartRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/api/products", productRoutes);
app.use("/api/restaurants", restaurantRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/notifications/dashboard", dashboardNotificationRoutes);
app.use("/api/credits", creditsRoutes);
app.use("/api/ai", aiAssistantRoutes);
app.use("/api/menu-agent", menuAgentRoutes);
app.use("/api/order-agent", orderAgentRoutes);

app.get("/payment/result", (req, res) => {
  res.json({
    message: req.t("common.paymentFinished"),
    success: true,
  });
});
app.use("/payment", paymentLimiter, paymentRoutes);

app.get("/", (req, res) => {
  res.json({ status: "success", message: req.t("common.apiRunning") });
});

// Catch-all for unmatched routes. Express already responds 404 by
// default for these (not 500), but with an unstructured HTML page —
// this keeps the response JSON, consistent with the rest of the API.
app.use((req, res) => {
  res.status(404).json({
    status: "fail",
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use((err, req, res, next) => {
  if (err instanceof appError) {
    return res.status(err.statusCode).json({
      status: err.status,
      message: err.message,
    });
  }

  if (err.name === "ValidationError") {
    return res.status(400).json({
      status: "fail",
      message: err.message,
    });
  }

  if (err.name === "CastError") {
    return res.status(400).json({
      status: "fail",
      message: req.t("common.invalidId"),
    });
  }

  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({
      status: "fail",
      message: req.t("common.invalidToken"),
    });
  }

  if (err.name === "TokenExpiredError") {
    return res.status(401).json({
      status: "fail",
      message: req.t("common.tokenExpired"),
    });
  }

  // Mongoose optimistic-concurrency conflict: this document was saved
  // by another request between our read and our write (e.g. two
  // dashboard tabs, or two Profile sections saved back-to-back).
  // Most routes that hit this often (like updateMyRestaurant) already
  // retry internally, so reaching here means retries were exhausted
  // or the route doesn't retry — either way, a 409 telling the client
  // to reload and try again is far more useful than a raw 500.
  if (err.name === "VersionError") {
    return res.status(409).json({
      status: "fail",
      message: req.t("common.conflictRetry"),
    });
  }

  if (err.code === 11000) {
    return res.status(400).json({
      status: "fail",
      message: req.t("common.duplicateFieldValue"),
      fields: err.keyValue,
    });
  }

  console.error("Unexpected Error:", err);

  const isDev = process.env.NODE_ENV !== "production";

  res.status(500).json({
    status: "error",
    message:
      process.env.NODE_ENV === "production"
        ? req.t("common.somethingWentWrong")
        : err.message,
    // Stack traces only ever go out in non-production environments.
    ...(isDev && { stack: err.stack }),
  });
});

export default app;