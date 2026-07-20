import rateLimit from "express-rate-limit";

// Baseline limiter applied to the whole API — a safety net against
// scripted abuse hitting any endpoint.
export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});

// Stricter limiter for auth endpoints — login/register/forgot-password
// are the classic brute-force/abuse targets, so they get a much
// tighter budget than the rest of the API.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many auth attempts, please try again later.",
  },
});

// Payment endpoints touch real money and an external gateway — also
// kept tighter than the general baseline.
export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many payment requests, please try again later.",
  },
});
