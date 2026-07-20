import mongoose from "mongoose";
import {
  localizedStringSchema,
  localizedStringValidator,
} from "../utils/localizedFields.js";
import { ORDER_STATUS } from "../utils/orderStatus.js";
import { getNextSequence } from "./counter.model.js";

const orderSchema = new mongoose.Schema(
  {
    // Auto-incremented human-readable order number (e.g. 1001, 1002…)
    orderNumber: {
      type: Number,
      unique: true,
      sparse: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Derived server-side from items at checkout — never client-supplied.
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
    },

    // Snapshot of delivery details at checkout time (user profile may
    // change later, order history should reflect what was used).
    customerName: {
      type: String,
      required: true,
      trim: true,
    },

    customerPhone: {
      type: String,
      required: true,
      trim: true,
    },

    address: {
      type: String,
      required: true,
      trim: true,
    },

    items: [
      {
        product: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Product",
          required: true,
        },

        name: {
          type: localizedStringSchema,
          required: true,
          validate: localizedStringValidator,
        },

        quantity: {
          type: Number,
          required: true,
          min: 1,
        },

        price: {
          type: Number,
          required: true,
          min: 0,
        },
      },
    ],

    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    deliveryFee: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    tax: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    currency: {
      type: String,
      default: "EGP",
      uppercase: true,
      trim: true,
    },

    notes: {
      type: String,
      default: "",
      trim: true,
    },

    // ── Order Credits System ──
    // "food_order"      → a normal customer order (existing flow, unchanged).
    // "credit_purchase" → a restaurant buying more Order Credits for itself.
    // Both reuse this same Order model + Paymob flow + webhook on purpose,
    // so no extra collection/table is needed for the credits system.
    orderType: {
      type: String,
      enum: ["food_order", "credit_purchase"],
      default: "food_order",
    },
    // Only meaningful when orderType === "credit_purchase": how many
    // Order Credits to add to the restaurant once payment succeeds.
    creditsToAdd: { type: Number, default: 0, min: 0 },
    // Idempotency guard for the credits system — flips to true the
    // moment the credits have been added to the restaurant, inside the
    // same webhook transaction. Prevents double-crediting if Paymob
    // sends the webhook more than once for the same transaction.
    creditsApplied: { type: Boolean, default: false },

    paymentMethod: {
      type: String,
      enum: ["cash", "card"],
      default: "cash",
    },

    // ── Payment status (Paymob) ──
    status: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded", "cancelled"],
      default: "pending",
    },

    // ── Fulfilment status (restaurant kitchen → delivery) ──
    // Separate from payment status so the two lifecycles don't
    // interfere: an order can be "paid" and "Preparing" simultaneously.
    // Includes both the new ORDER_STATUS vocabulary and the legacy
    // string values (see utils/orderStatus.js LEGACY_ORDER_STATUS_MAP)
    // so existing and new orders both validate correctly.
    orderStatus: {
      type: String,
      enum: [
        ORDER_STATUS.CONFIRMED,
        ORDER_STATUS.PREPARING,
        ORDER_STATUS.OUT_FOR_DELIVERY,
        ORDER_STATUS.DELIVERED,
        ORDER_STATUS.CANCELLED,
        "New",
        "Preparing",
        "On Delivery",
        "Delivered",
      ],
      default: ORDER_STATUS.CONFIRMED,
    },

    // Full audit trail of every orderStatus change.
    timeline: [
      {
        status: {
          type: String,
          required: true,
        },

        time: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    // ── Dashboard notification tracking ──
    // Flips to true once the restaurant admin has opened/acknowledged
    // this order from the dashboard. Powers the "new order" badge/count
    // without needing a separate notifications collection.
    seenByAdmin: {
      type: Boolean,
      default: false,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    // Tracks whether stock has been deducted for this order yet — an
    // idempotency guard so the webhook never double-deducts stock if
    // Paymob sends the same confirmation more than once.
    inventoryStatus: {
      type: String,
      enum: ["pending", "deducted", "restored"],
      default: "pending",
    },

    paymobOrderId: {
      type: String,
      default: null,
    },

    paymobTransactionId: {
      type: String,
      default: null,
    },

    paymentToken: {
      type: String,
      default: null,
    },
  },
  { timestamps: true },
);

// Auto-generate an incrementing orderNumber before the first save, and
// seed the timeline with the initial status if the caller forgot to.
//
// Uses an atomic counter (see counter.model.js) instead of "find the
// current highest orderNumber and add one" — the latter approach has a
// real (if rare) race condition: two orders created in the same instant
// could both compute the same "next" number before either had saved,
// producing a duplicate-key error or, worse, silently colliding.
orderSchema.pre("validate", async function () {
  if (this.orderNumber == null) {
    this.orderNumber = await getNextSequence("orderNumber");
  }

  if (this.isNew && this.timeline.length === 0) {
    this.timeline.push({ status: this.orderStatus });
  }
});

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ restaurant: 1, createdAt: -1 });
// Compound indexes for dashboard queries
orderSchema.index({ restaurant: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ restaurant: 1, createdAt: -1, orderStatus: 1 });
orderSchema.index({ restaurant: 1, status: 1, createdAt: -1 });

export default mongoose.model("Order", orderSchema);
