import mongoose from "mongoose";
import { appError } from "../utils/appError.js";

// Scoped validation middleware for the restaurant dashboard routes
// only. Lightweight, hand-rolled (no new dependency needed for rules
// this simple) — if validation needs grow across more of the app
// later, this is the natural place to swap in zod/Joi.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[\d+\-\s()]{7,20}$/;
const VALID_STATUSES = ["pending", "active", "suspended"];

export const validateCreateRestaurant = (req, res, next) => {
  const { name, image, description, location, phone, email } = req.body;
  const errors = [];

  if (!name || typeof name !== "string" || !name.trim()) {
    errors.push("name is required");
  }
  if (!image || typeof image !== "string" || !image.trim()) {
    errors.push("image is required");
  }
  if (!description || typeof description !== "string" || !description.trim()) {
    errors.push("description is required");
  }
  if (!location || typeof location !== "string" || !location.trim()) {
    errors.push("location is required");
  }
  if (phone !== undefined && phone !== "" && !PHONE_REGEX.test(phone)) {
    errors.push("phone format is invalid");
  }
  if (email !== undefined && email !== "" && !EMAIL_REGEX.test(email)) {
    errors.push("email format is invalid");
  }

  if (errors.length) {
    return next(new appError(errors.join(", "), 400));
  }

  next();
};

export const validateUpdateRestaurant = (req, res, next) => {
  const {
    name, image, description, location, phone, email,
    lat, lng,
    deliveryRadiusKm, acceptOnlineOrders, isDeliveryAvailable,
    acceptCash, acceptCard, workingHours,
  } = req.body;
  const errors = [];

  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    errors.push('name must be a non-empty string');
  }
  if (image !== undefined && (typeof image !== 'string' || !image.trim())) {
    errors.push('image must be a non-empty string');
  }
  if (description !== undefined && (typeof description !== 'string' || !description.trim())) {
    errors.push('description must be a non-empty string');
  }
  if (location !== undefined && (typeof location !== 'string' || !location.trim())) {
    errors.push('location must be a non-empty string');
  }
  if (phone !== undefined && phone !== '' && !PHONE_REGEX.test(phone)) {
    errors.push('phone format is invalid');
  }
  if (email !== undefined && email !== '' && !EMAIL_REGEX.test(email)) {
    errors.push('email format is invalid');
  }

  // lat/lng — optional numbers
  if (lat !== undefined && lat !== null && typeof lat !== 'number') {
    errors.push('lat must be a number');
  }
  if (lng !== undefined && lng !== null && typeof lng !== 'number') {
    errors.push('lng must be a number');
  }

  if (deliveryRadiusKm !== undefined) {
    const n = Number(deliveryRadiusKm);
    if (isNaN(n) || n <= 0 || n > 100) {
      errors.push('deliveryRadiusKm must be a number between 1 and 100');
    }
  }

  const boolFields = { acceptOnlineOrders, isDeliveryAvailable, acceptCash, acceptCard };
  for (const [key, value] of Object.entries(boolFields)) {
    if (value !== undefined && typeof value !== 'boolean') {
      errors.push(`${key} must be true or false`);
    }
  }

  // workingHours validated in controller (only if present)
  // skip here to avoid double-error

  if (errors.length) {
    return next(new appError(errors.join(', '), 400));
  }

  next();
};

export const validateRestaurantStatusUpdate = (req, res, next) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return next(new appError("Invalid restaurant id", 400));
  }

  // Normalize casing — a frontend sending "Approved" or "PENDING"
  // shouldn't get rejected over formatting. Write the normalized
  // value back so the controller always sees the canonical lowercase
  // form, regardless of what was sent.
  const status =
    typeof req.body.status === "string"
      ? req.body.status.trim().toLowerCase()
      : req.body.status;

  if (!status || !VALID_STATUSES.includes(status)) {
    return next(
      new appError(`status must be one of: ${VALID_STATUSES.join(", ")}`, 400)
    );
  }

  req.body.status = status; // canonical lowercase value for the controller

  next();
};

