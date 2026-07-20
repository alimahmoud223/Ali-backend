import express from "express";

import {
  createReview,
  getRestaurantReviews,
  getRestaurantReviewStats,
  escalateReview,
  resolveReview,
} from "../controllers/review.controller.js";

import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import {
  validateCreateReview,
  validateReviewIdParam,
  validateReviewListQuery,
  validateEscalateReview,
} from "../middlewares/review.validation.js";

const router = express.Router();

/* ── Customer ── */
router.post("/", auth, validateCreateReview, createReview);

/* ── Dashboard — seller أو admin ── */
router.get(
  "/restaurant/me",
  auth,
  allowTo("seller", "admin", "super-admin"),
  validateReviewListQuery,
  getRestaurantReviews
);
router.get(
  "/restaurant/me/stats",
  auth,
  allowTo("seller", "admin", "super-admin"),
  getRestaurantReviewStats
);

router.patch(
  "/:id/escalate",
  auth,
  allowTo("seller", "admin", "super-admin"),
  validateEscalateReview,
  escalateReview
);
router.patch(
  "/:id/resolve",
  auth,
  allowTo("seller", "admin", "super-admin"),
  validateReviewIdParam,
  resolveReview
);

export default router;
