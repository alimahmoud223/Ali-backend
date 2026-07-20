import asyncHandler from "express-async-handler";
import Review from "../models/review.model.js";
import Order from "../models/order.model.js";
import Restaurant from "../models/restaurant.model.js";
import { appError } from "../utils/appError.js";
import { ORDER_STATUS, normalizeOrderStatus } from "../utils/orderStatus.js";

// Shared helper — every dashboard-side review route is scoped to the
// logged-in seller's own restaurant.
async function getOwnedRestaurantOrFail(userId, next) {
  const restaurant = await Restaurant.findOne({ owner: userId });
  if (!restaurant) {
    next(new appError("No restaurant profile found for this account", 404));
    return null;
  }
  return restaurant;
}

function periodCutoff(period) {
  if (period === "week") {
    return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  }
  if (period === "month") {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  return null; // "all" or unspecified — no cutoff
}

/* ──────────────────────────────────────────────
   CUSTOMER — leave a review on a completed order
   ────────────────────────────────────────────── */

// POST /api/reviews
export const createReview = asyncHandler(async (req, res, next) => {
  const { order: orderId, rating, comment, wouldOrderAgain } = req.body;

  const order = await Order.findById(orderId);

  if (!order) {
    return next(new appError("Order not found", 404));
  }

  if (order.user.toString() !== req.user.id) {
    return next(new appError("You can only review your own orders", 403));
  }

  if (normalizeOrderStatus(order.orderStatus) !== ORDER_STATUS.DELIVERED) {
    return next(new appError("Only delivered orders can be reviewed", 400));
  }

  // Defensive: restaurant is required on Order going forward, but any
  // order created before that field existed wouldn't have it. Fail
  // cleanly here instead of letting it hit Review's own schema
  // validation and surface as an opaque 500.
  if (!order.restaurant) {
    return next(
      new appError("This order has no associated restaurant and cannot be reviewed", 400)
    );
  }

  try {
    const review = await Review.create({
      restaurant: order.restaurant,
      customer: req.user.id,
      order: order._id,
      rating,
      comment,
      wouldOrderAgain,
    });

    await Restaurant.recalculateRating(order.restaurant);

    res.status(201).json({
      success: true,
      message: "Review submitted successfully",
      data: review,
    });
  } catch (err) {
    // Race condition: two simultaneous review submissions for the same
    // order. The unique index on `order` catches it at the DB level.
    if (err.code === 11000) {
      return next(new appError("This order has already been reviewed", 400));
    }
    throw err;
  }
});

/* ──────────────────────────────────────────────
   DASHBOARD — restaurant owner ("seller")
   ────────────────────────────────────────────── */

// GET /api/reviews/restaurant/me
// Backs the Reviews & Feedback tab's review list, with the same
// filters as the dashboard's dropdowns (rating, time period) plus
// pagination.
export const getRestaurantReviews = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const { rating, maxRating, period, resolved } = req.query;
  const page = req.query.page ? Number(req.query.page) : 1;
  const limit = req.query.limit ? Number(req.query.limit) : 20;

  const filter = { restaurant: restaurant._id };

  if (rating) {
    filter.rating = Number(rating);
  } else if (maxRating) {
    filter.rating = { $lte: Number(maxRating) };
  }

  // فلتر الـ resolved
  if (resolved === 'true')  filter.isResolved = true;
  if (resolved === 'false') filter.isResolved = { $ne: true };

  const cutoff = periodCutoff(period);
  if (cutoff) {
    filter.createdAt = { $gte: cutoff };
  }

  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .populate("customer", "firstName lastName")
      .populate("order", "_id")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Review.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    data: reviews,
  });
});

// GET /api/reviews/restaurant/me/stats
// Backs the three summary cards at the top of the Reviews & Feedback
// tab: overall rating, rating breakdown, and sentiment analysis — plus
// the "would order again" percentage.
//
// Note: the mockup also shows an "avg delivery time" stat. That isn't
// included here on purpose — Order has no delivery/fulfillment
// timestamps yet (only payment status), so there's no real data to
// compute it from. That belongs to the Orders Management module once
// delivery tracking exists, rather than faking a number now.
export const getRestaurantReviewStats = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const restaurantId = restaurant._id;

  const [ratingBreakdown, sentimentBreakdown, wouldOrderAgainStats, totals] =
    await Promise.all([
      Review.aggregate([
        { $match: { restaurant: restaurantId } },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ]),
      Review.aggregate([
        { $match: { restaurant: restaurantId } },
        { $group: { _id: "$sentiment", count: { $sum: 1 } } },
      ]),
      Review.aggregate([
        {
          $match: {
            restaurant: restaurantId,
            wouldOrderAgain: { $ne: null },
          },
        },
        {
          $group: {
            _id: null,
            yes: { $sum: { $cond: ["$wouldOrderAgain", 1, 0] } },
            total: { $sum: 1 },
          },
        },
      ]),
      Review.aggregate([
        { $match: { restaurant: restaurantId } },
        {
          $group: {
            _id: null,
            avgRating: { $avg: "$rating" },
            totalReviews: { $sum: 1 },
          },
        },
      ]),
    ]);

  const ratingCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of ratingBreakdown) {
    ratingCounts[row._id] = row.count;
  }

  const sentimentCounts = { positive: 0, neutral: 0, negative: 0 };
  for (const row of sentimentBreakdown) {
    sentimentCounts[row._id] = row.count;
  }

  const totalReviews = totals[0]?.totalReviews ?? 0;
  const avgRating = totals[0]?.avgRating
    ? Math.round(totals[0].avgRating * 10) / 10
    : 0;

  const toPercent = (count) =>
    totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;

  const wouldOrderAgainPercent =
    wouldOrderAgainStats[0]?.total > 0
      ? Math.round(
          (wouldOrderAgainStats[0].yes / wouldOrderAgainStats[0].total) * 100
        )
      : null; // null = not enough data (nobody answered the question yet)

  res.status(200).json({
    success: true,
    data: {
      avgRating,
      totalReviews,
      wouldOrderAgainPercent,
      ratingBreakdown: [5, 4, 3, 2, 1].map((star) => ({
        star,
        count: ratingCounts[star],
        percent: toPercent(ratingCounts[star]),
      })),
      sentiment: {
        positive: {
          count: sentimentCounts.positive,
          percent: toPercent(sentimentCounts.positive),
        },
        neutral: {
          count: sentimentCounts.neutral,
          percent: toPercent(sentimentCounts.neutral),
        },
        negative: {
          count: sentimentCounts.negative,
          percent: toPercent(sentimentCounts.negative),
        },
      },
    },
  });
});

// PATCH /api/reviews/:id/escalate
export const escalateReview = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const review = await Review.findOne({
    _id: req.params.id,
    restaurant: restaurant._id,
  });

  if (!review) {
    return next(new appError("Review not found", 404));
  }

  // Improvement #3 — prevent duplicate escalation.
  if (review.isEscalated) {
    return next(new appError("Review is already escalated", 400));
  }

  review.isEscalated     = true;
  review.escalatedAt     = new Date();                        // Improvement #5
  review.escalationReason = req.body.reason?.trim() || null; // Improvement #8

  await review.save();

  res.status(200).json({
    success: true,
    message: "Review escalated",
    data: review,
  });
});

// PATCH /api/reviews/:id/resolve
export const resolveReview = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const review = await Review.findOne({
    _id: req.params.id,
    restaurant: restaurant._id,
  });

  if (!review) {
    return next(new appError("Review not found", 404));
  }

  // Improvement #1 — must be escalated before it can be resolved.
  if (!review.isEscalated) {
    return next(new appError("Review must be escalated before it can be resolved", 400));
  }

  // Improvement #4 — prevent resolving an already resolved review.
  if (review.isResolved) {
    return next(new appError("Review is already resolved", 400));
  }

  review.isResolved  = true;
  review.isEscalated = false;      // Improvement #2 — clear escalation flag
  review.resolvedAt  = new Date(); // Improvement #6
  review.resolvedBy  = req.user.id; // Improvement #7

  await review.save();

  res.status(200).json({
    success: true,
    message: "Review marked as resolved",
    data: review,
  });
});
