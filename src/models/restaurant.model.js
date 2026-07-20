import mongoose from "mongoose";
import {
  localizedStringSchema,
  localizedStringValidator,
} from "../utils/localizedFields.js";
import {
  DAYS_OF_WEEK,
  TIME_REGEX,
  validateWorkingHours,
} from "../utils/workingHoursValidator.js";

const workingHourSchema = new mongoose.Schema(
  {
    day: { type: String, enum: DAYS_OF_WEEK, required: true },
    open: {
      type: String,
      default: "09:00",
      match: [TIME_REGEX, "open time must be in 24-hour HH:mm format"],
    },
    close: {
      type: String,
      default: "23:00",
      match: [TIME_REGEX, "close time must be in 24-hour HH:mm format"],
    },
    isOpen: { type: Boolean, default: true },
  },
  { _id: false },
);

const defaultWorkingHours = () => [
  { day: "Monday", open: "09:00", close: "23:00", isOpen: true },
  { day: "Tuesday", open: "09:00", close: "23:00", isOpen: true },
  { day: "Wednesday", open: "09:00", close: "23:00", isOpen: true },
  { day: "Thursday", open: "09:00", close: "23:00", isOpen: true },
  { day: "Friday", open: "09:00", close: "23:59", isOpen: true },
  { day: "Saturday", open: "10:00", close: "23:59", isOpen: true },
  { day: "Sunday", open: "10:00", close: "23:59", isOpen: false },
];

const restaurantSchema = new mongoose.Schema(
  {
    // ── Ownership ──
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      unique: true,
      sparse: true,
    },

    // ── Basic Information (localized: {en, ar}) ──
    name: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    image: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    location: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    phone: { type: String },
    email: { type: String },

    // ── Approval / visibility ──
    // "pending" → waiting for admin approval
    // "active"  → visible on home page
    // "suspended" → hidden, blocked by admin
    status: {
      type: String,
      enum: ["pending", "active", "suspended"],
      default: "pending",
    },

    // ── Business model (Admin-controlled) ──
    commissionRate: {
      type: Number,
      default: 10,
      min: 0,
      max: 100,
    },

    subscriptionEndDate: {
      type: Date,
      default: null,
    },

    // ── Legacy order cap (used by admin's OrderLimitRequest flow and the
    // AI restaurant document builder). Kept alongside orderCredits below
    // until the two systems are reconciled while resolving
    // admin/payment/webhook controllers. ──
    maxOrders: {
      type: Number,
      default: 100,
      min: 0,
    },

    // ── Order Credits System ──
    // Number of orders this restaurant is still allowed to receive.
    // New restaurants start with 100 free credits. Decremented by 1
    // for every successfully paid order (see webhook.controller.js),
    // increased when the seller buys more (see credits.controller.js).
    orderCredits: {
      type: Number,
      default: 100,
      min: 0,
    },

    // Below this remaining amount, the dashboard shows a warning +
    // "Renew Plan" prompt. Kept per-restaurant (not hardcoded) in case
    // it needs to be tuned per plan later.
    lowCreditsThreshold: {
      type: Number,
      default: 30,
      min: 0,
    },

    // ── Home page display ──
    // rating/numReviews are derived — never set directly by the seller.
    // Recalculated by Restaurant.recalculateRating() after each review.
    rating: { type: Number, default: 0, min: 0, max: 5 },
    numReviews: { type: Number, default: 0, min: 0 },
    deliveryTime: { type: String, default: "30-40 min", trim: true },
    isFeatured: { type: Boolean, default: false },

    // ── Delivery Settings ──
    deliveryRadiusKm: { type: Number, default: 5 },
    acceptOnlineOrders: { type: Boolean, default: true },
    isDeliveryAvailable: { type: Boolean, default: true },
    acceptCash: { type: Boolean, default: true },
    acceptCard: { type: Boolean, default: true },

    // ── Working Hours ──
    workingHours: {
      type: [workingHourSchema],
      default: defaultWorkingHours,
      validate: {
        validator: function (arr) {
          // Skip validation if the field wasn't modified in this operation
          // (avoids re-validating existing DB data on unrelated saves)
          if (this.isNew === false && !this.isModified("workingHours")) {
            return true;
          }
          // Allow empty array (not yet set) — default will fill it in
          if (!arr || arr.length === 0) return true;
          const error = validateWorkingHours(arr);
          if (error) throw new Error(error);
          return true;
        },
      },
    },
  },
  { timestamps: true },
);

restaurantSchema.statics.recalculateRating = async function (restaurantId) {
  const Review = mongoose.model("Review");
  const stats = await Review.aggregate([
    { $match: { restaurant: new mongoose.Types.ObjectId(restaurantId) } },
    { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await this.findByIdAndUpdate(restaurantId, {
    rating: stats[0]?.avg ? Math.round(stats[0].avg * 10) / 10 : 0,
    numReviews: stats[0]?.count ?? 0,
  });
};

restaurantSchema.index({ "name.en": 1 });
restaurantSchema.index({ "name.ar": 1 });
restaurantSchema.index({ status: 1 });
restaurantSchema.index({ rating: -1 });

const Restaurant = mongoose.model("Restaurant", restaurantSchema);

export default Restaurant;
