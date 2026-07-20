import mongoose from "mongoose";
import { appError } from "../utils/appError.js";

// Scoped validation for the review routes only — same lightweight,
// hand-rolled approach used for the restaurant dashboard routes.

export const validateCreateReview = (req, res, next) => {
  const { order, comment, wouldOrderAgain } = req.body;
  const errors = [];

  if (!order || !mongoose.Types.ObjectId.isValid(order)) {
    errors.push("order must be a valid order id");
  }

  // A frontend form/select can easily send "5" instead of 5 — coerce
  // before validating so a valid numeric string isn't wrongly rejected.
  const rating =
    typeof req.body.rating === "string"
      ? Number(req.body.rating)
      : req.body.rating;

  if (
    rating === undefined ||
    typeof rating !== "number" ||
    Number.isNaN(rating) ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    errors.push("rating must be an integer between 1 and 5");
  }

  if (!comment || typeof comment !== "string" || !comment.trim()) {
    errors.push("comment is required");
  } else if (comment.trim().length > 1000) {
    errors.push("comment must be 1000 characters or fewer");
  }

  if (wouldOrderAgain !== undefined && typeof wouldOrderAgain !== "boolean") {
    errors.push("wouldOrderAgain must be true or false");
  }

  if (errors.length) {
    return next(new appError(errors.join(", "), 400));
  }

  req.body.rating = rating; // canonical numeric value for the controller

  next();
};

export const validateReviewIdParam = (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new appError("Invalid review id", 400));
  }
  next();
};

// Validates the optional escalation reason (Improvement #8).
export const validateEscalateReview = (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new appError("Invalid review id", 400));
  }

  const { reason } = req.body;

  if (reason !== undefined) {
    if (typeof reason !== "string" || !reason.trim()) {
      return next(new appError("reason must be a non-empty string", 400));
    }
    if (reason.trim().length > 500) {
      return next(new appError("reason must be 500 characters or fewer", 400));
    }
  }

  next();
};

const VALID_RATING_FILTERS = ["1", "2", "3", "4", "5"];
const VALID_PERIODS = ["week", "month", "all"];

export const validateReviewListQuery = (req, res, next) => {
  const { rating, maxRating, period, page, limit } = req.query;
  const errors = [];

  if (rating !== undefined && !VALID_RATING_FILTERS.includes(rating)) {
    errors.push("rating must be one of: 1, 2, 3, 4, 5");
  }
  if (maxRating !== undefined && !VALID_RATING_FILTERS.includes(maxRating)) {
    errors.push("maxRating must be one of: 1, 2, 3, 4, 5");
  }
  if (period !== undefined && !VALID_PERIODS.includes(period)) {
    errors.push(`period must be one of: ${VALID_PERIODS.join(", ")}`);
  }
  if (page !== undefined && (!/^\d+$/.test(page) || Number(page) < 1)) {
    errors.push("page must be a positive integer");
  }
  if (
    limit !== undefined &&
    (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)
  ) {
    errors.push("limit must be an integer between 1 and 100");
  }

  if (errors.length) {
    return next(new appError(errors.join(", "), 400));
  }

  next();
};
