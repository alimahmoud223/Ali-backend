import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import { paymentLimiter } from "../middlewares/rateLimiter.middleware.js";
import {
  getCreditsStatus,
  purchaseCredits,
  getCreditsHistory,
} from "../controllers/credits.controller.js";

const router = Router();

// Order Credits belong to the restaurant owner only — same role set
// used across the rest of the dashboard (dashboard.routes.js).
router.use(auth, allowTo("seller", "admin", "super-admin"));

router.get("/status",  getCreditsStatus);
router.get("/history", getCreditsHistory);
// Touches the payment gateway — same rate limiting as /payment/pay.
router.post("/purchase", paymentLimiter, purchaseCredits);

export default router;
