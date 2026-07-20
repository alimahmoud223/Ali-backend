import mongoose from "mongoose";

export const SUPPORTED_LANGUAGES = ["en", "ar"];

export const localizedStringSchema = new mongoose.Schema(
  {
    en: {
      type: String,
      default: "",
      trim: true,
    },
    ar: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { _id: false }
);

export const localizedStringValidator = {
  validator(value) {
    if (typeof value === "string") {
      return value.trim().length > 0;
    }

    return Boolean(value?.en || value?.ar);
  },
  message: "At least one localized value is required",
};

export function toLocalizedValue(value, fallback = "") {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return {
      en: value.en ?? fallback,
      ar: value.ar ?? "",
    };
  }

  return {
    en: value ?? fallback,
    ar: "",
  };
}

