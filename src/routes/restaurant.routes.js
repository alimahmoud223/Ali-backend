import express from "express";
import upload from "../middlewares/upload.middlewares.js";

import {
  getAllRestaurants,
  getFeaturedRestaurants,
  getRestaurant,
  createRestaurant,
  getMyRestaurant,
  updateMyRestaurant,
  uploadRestaurantImage,
  getRestaurantOrders,
  updateRestaurant,
  deleteRestaurant,
  updateRestaurantStatus,
  requestOrderLimitIncrease,
} from "../controllers/restaurant.controller.js";

import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import {
  validateCreateRestaurant,
  validateUpdateRestaurant,
  validateRestaurantStatusUpdate,
} from "../middlewares/restaurant.validation.js";

import mongoose from "mongoose";
import { appError } from "../utils/appError.js";

const router = express.Router();

// Runs for every route in this file that has a `:id` param, before the
// controller. Rejects malformed ids with a clean 404 instead of letting
// Restaurant.findById(...) throw a Mongoose CastError further down
// (which the global error handler turns into a generic "Invalid id"
// 400 — correct, but this is clearer and stops it one layer earlier).
router.param("id", (req, res, next, id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return next(new appError(req.t("common.invalidId"), 404));
  }
  next();
});

/* ── Public ── */
router.get("/", getAllRestaurants);
router.get("/featured", getFeaturedRestaurants);

/* ── Dashboard — seller / admin ──
   "/me" declared before "/:id" so it's never shadowed. */
router.get(
  "/me",
  auth,
  allowTo("seller", "admin", "super-admin"),
  getMyRestaurant,
);
router.put(
  "/me",
  auth,
  allowTo("seller", "admin", "super-admin"),
  validateUpdateRestaurant,
  updateMyRestaurant,
);
router.post(
  "/me/image",
  auth,
  allowTo("seller", "admin", "super-admin"),
  upload.single("image"),
  uploadRestaurantImage,
);
router.post(
  "/",
  auth,
  allowTo("seller", "super-admin", "admin"),
  validateCreateRestaurant,
  createRestaurant,
);

router.post(
  "/:id/order-limit-request",
  auth,
  allowTo("seller", "admin", "super-admin"),
  requestOrderLimitIncrease,
);

/* ── Single restaurant (public detail + seller/admin orders) ── */
router.get("/:id", getRestaurant);
router.get("/:id/orders", auth, getRestaurantOrders);

/* ── Admin / Super-admin ── */
router.put("/:id", auth, allowTo("admin", "super-admin"), updateRestaurant);
router.delete("/:id", auth, allowTo("admin", "super-admin"), deleteRestaurant);
router.patch(
  "/:id/status",
  auth,
  allowTo("super-admin"),
  validateRestaurantStatusUpdate,
  updateRestaurantStatus,
);

export default router;
