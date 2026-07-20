import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // One review per order — derived from the order, never trusted
    // from client input (see review.controller.js createReview).
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      unique: true,
    },

    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    // null = customer didn't answer this optional question
    wouldOrderAgain: {
      type: Boolean,
      default: null,
    },

    // Derived from `rating`, not client-settable — see the pre-validate
    // hook below. This is a deliberate, deterministic rating->sentiment
    // mapping rather than real NLP sentiment analysis, since there's no
    // sentiment-analysis library in this project. If genuine text-based
    // sentiment analysis is wanted later, this hook is the place to
    // swap in a real model/service.
    sentiment: {
      type: String,
      enum: ["positive", "neutral", "negative"],
    },

    // Owner-side workflow, mainly relevant to low-rating/complaint
    // reviews — surfaced as "Escalate" / "Resolve" buttons on the
    // dashboard.
    isEscalated: { type: Boolean, default: false },
    isResolved:  { type: Boolean, default: false },

    // Audit trail for escalation/resolution lifecycle.
    escalatedAt:      { type: Date, default: null },
    resolvedAt:       { type: Date, default: null },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref:  "User",
      default: null,
    },
    // Optional reason the seller provides when escalating.
    escalationReason: { type: String, trim: true, default: null },
  },
  { timestamps: true }
);

reviewSchema.pre("validate", function () {
  if (this.rating >= 4) this.sentiment = "positive";
  else if (this.rating === 3) this.sentiment = "neutral";
  else this.sentiment = "negative";
});

// Speeds up the dashboard's restaurant-scoped review list/stats queries.
reviewSchema.index({ restaurant: 1, createdAt: -1 });

const Review = mongoose.model("Review", reviewSchema);

export default Review;
