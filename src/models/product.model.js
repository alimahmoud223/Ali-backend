import mongoose from "mongoose";
import {
  localizedStringSchema,
  localizedStringValidator,
} from "../utils/localizedFields.js";

const sizeSchema = new mongoose.Schema(
  {
    size: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const addonSchema = new mongoose.Schema(
  {
    name: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const productSchema = new mongoose.Schema(
  {
    // Required so every product (and therefore every order built from
    // products) can always be traced back to the restaurant that owns
    // it — needed for restaurant-scoped orders/reviews on the dashboard.
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },

    name: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    description: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    category: {
      type: localizedStringSchema,
      required: true,
      validate: localizedStringValidator,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    image: {
      type: String,
      default: null,
    },

    stock: {
      type: Number,
      default: 0,
    },

    // ── Low-stock alerting ──
    // When stock drops to (or below) this number, the admin dashboard
    // shows a "running low" notification for this item. Admin-editable
    // per product (e.g. a drink might need a higher threshold than a
    // limited daily special).
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },

    isAvailable: {
      type: Boolean,
      default: true,
    },

    // ── Pricing & Discounts ──
    // basePrice holds the original price before any discount is applied.
    basePrice: {
      type: Number,
      required: true,
      min: 0,
    },

    discount: {
      percentage: { type: Number, default: 0, min: 0, max: 100 },
      isActive: { type: Boolean, default: false },
    },

    // ── Preparation ──
    PreparationTime: {
      type: String,
      default: null,
    },

    // ── Nutrition Info ──
    calories: { type: Number, default: null },
    Protein: { type: Number, default: null },
    carbs: { type: Number, default: null },
    fat: { type: Number, default: null },

    ingredients: {
      type: [localizedStringSchema],
      default: [],
    },

    allergens: {
      type: localizedStringSchema,
    },

    // ── Dietary Flags ──
    fastingFriendly: { type: Boolean, default: false },
    diabetesFriendly: { type: Boolean, default: false },
    glutenFree: { type: Boolean, default: false },
    vegan: { type: Boolean, default: false },

    // ── Sizes & Add-ons ──
    // Optional: if sizes are defined, each size has its own price.
    sizes: { type: [sizeSchema], default: [] },
    addons: { type: [addonSchema], default: [] },

    // ── Display Order ──
    // Used by reorderProducts to control menu display sequence.
    displayOrder: { type: Number, default: 0 },
  },
  {
    timestamps: true,
  },
);

productSchema.set("toJSON", { virtuals: true });
productSchema.index({ "name.en": 1 });
productSchema.index({ "name.ar": 1 });
productSchema.index({ restaurant: 1, "category.en": 1 });
productSchema.index({ restaurant: 1, "category.ar": 1 });

const Product = mongoose.model("Product", productSchema);
export default Product;