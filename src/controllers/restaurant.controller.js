import asyncHandler from "express-async-handler";
import Restaurant from "../models/restaurant.model.js";
import Order from "../models/order.model.js";
import User from "../models/user.model.js";
import OrderLimitRequest from "../models/orderLimitRequest.model.js";
import { appError } from "../utils/appError.js";
import { validateWorkingHours } from "../utils/workingHoursValidator.js";
import {
  getRequestLanguage,
  localizeList,
  localizeObject,
  localizedSearchFilter,
  shouldLocalizeResponse,
} from "../utils/localize.js";
import { normalizeLocalizedBody } from "../utils/normalizeLocalized.js";
import {
  safeIndexRestaurantById as indexRestaurantById,
  safeRemoveRestaurantFromAiIndex as removeRestaurantFromAiIndex,
} from "../ai/indexing/ragIndexing.service.js";

const restaurantLocalizedFields = ["name", "description", "location"];

/* ──────────────────────────────────────────────
   PUBLIC — customer-facing home page
   ────────────────────────────────────────────── */

// GET /api/restaurants?search=&page=&limit=
export const getAllRestaurants = asyncHandler(async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 10, 50);
  const skip = (page - 1) * limit;

  const filter = { status: "active" };

  if (req.query.search) {
    Object.assign(filter, localizedSearchFilter("name", req.query.search));
  }

  const [restaurants, total] = await Promise.all([
    Restaurant.find(filter).skip(skip).limit(limit).sort({ createdAt: -1 }),
    Restaurant.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    page,
    totalPages: Math.ceil(total / limit),
    total,
    count: restaurants.length,
    data: shouldLocalizeResponse(req)
      ? localizeList(restaurants, getRequestLanguage(req))
      : restaurants,
  });
});

// GET /api/restaurants/featured
export const getFeaturedRestaurants = asyncHandler(async (req, res) => {
  const restaurants = await Restaurant.find({
    status: "active",
    isFeatured: true,
  });

  res.status(200).json({
    success: true,
    count: restaurants.length,
    data: shouldLocalizeResponse(req)
      ? localizeList(restaurants, getRequestLanguage(req))
      : restaurants,
  });
});

// GET /api/restaurants/:id
export const getRestaurant = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  res.status(200).json({
    success: true,
    data: shouldLocalizeResponse(req)
      ? localizeObject(restaurant, getRequestLanguage(req))
      : restaurant,
  });
});

/* ──────────────────────────────────────────────
   DASHBOARD — restaurant owner ("seller")
   ────────────────────────────────────────────── */

// POST /api/restaurants
// Seller creates their own profile. Super-admin can create for another
// admin/seller user by passing { owner: "<userId>" } in the body.
export const createRestaurant = asyncHandler(async (req, res, next) => {
  const isSuperAdmin = req.user.roles.includes("super-admin");
  let ownerId = req.user.id;

  if (isSuperAdmin && req.body.owner) {
    const ownerUser = await User.findById(req.body.owner);

    if (!ownerUser) {
      return next(new appError(req.t("restaurant.ownerNotFound"), 404));
    }

    const validOwnerRoles = ["admin", "super-admin", "seller"];
    if (!ownerUser.roles.some((role) => validOwnerRoles.includes(role))) {
      return next(new appError(req.t("restaurant.ownerNeedsAdmin"), 400));
    }

    ownerId = ownerUser._id;
  }

  // One owner = one restaurant profile.
  const alreadyExists = await Restaurant.findOne({ owner: ownerId });
  if (alreadyExists) {
    return next(new appError(req.t("restaurant.alreadyHasProfile"), 400));
  }

  const restaurantData = normalizeLocalizedBody(
    req.body,
    restaurantLocalizedFields,
  );

  let restaurant;
  try {
    restaurant = await Restaurant.create({
      ...restaurantData,
      owner: ownerId,
    });
  } catch (err) {
    // Race-condition safety net for the check above (unique index on owner).
    if (err.code === 11000) {
      return next(new appError(req.t("restaurant.alreadyHasProfile"), 400));
    }
    throw err;
  }

  await indexRestaurantById(restaurant._id);

  res.status(201).json({
    success: true,
    message: req.t("restaurant.created"),
    data: shouldLocalizeResponse(req)
      ? localizeObject(restaurant, getRequestLanguage(req))
      : restaurant,
  });
});

// POST /api/restaurants/me/image — رفع صورة المطعم على Cloudinary
export const uploadRestaurantImage = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findOne({ owner: req.user.id });
  if (!restaurant) {
    return next(new appError(req.t("restaurant.noRestaurant"), 404));
  }

  if (!req.file?.path) {
    return next(new appError("No image file uploaded", 400));
  }

  restaurant.image = req.file.path; // Cloudinary URL
  await restaurant.save();

  // Same reasoning as updateMyRestaurant — don't block the image-save
  // response on AI re-indexing.
  indexRestaurantById(restaurant._id).catch(() => {});

  res.status(200).json({
    success: true,
    message: "Image uploaded successfully",
    data: { image: restaurant.image },
  });
});

// GET /api/restaurants/me
export const getMyRestaurant = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findOne({ owner: req.user.id });

  if (!restaurant) {
    return next(new appError(req.t("restaurant.noRestaurant"), 404));
  }

  res.status(200).json({
    success: true,
    data: shouldLocalizeResponse(req)
      ? localizeObject(restaurant, getRequestLanguage(req))
      : restaurant,
  });
});

// PUT /api/restaurants/me
// Backs the dashboard "Save Changes" button — basic info + delivery
// settings + working hours in one call.
// rating/numReviews/status/commissionRate/subscriptionEndDate are
// admin-controlled or derived and are never accepted here.
//
// ── Concurrent saves ──
// The dashboard's Profile tab has 4 independent "sections" (info,
// location, delivery settings, hours), each with its own Save button,
// but they all PUT the same restaurant document. If two sections are
// saved back-to-back before the first request finishes (e.g. the user
// double-clicks, or clicks a second section's Save while the first is
// still in flight), the second .save() can race the first: it loaded
// the document at version N, the first request already bumped it to
// N+1, and Mongoose refuses to save over a version it didn't read —
// throwing a VersionError that used to bubble up as a raw 500
// ("Unexpected Error: VersionError..."). That's a normal, expected
// race for this UI (not corrupted data), so instead of failing the
// user's save outright, we re-fetch the now-current document, re-apply
// the same requested changes on top of it, and retry — a few times if
// needed — before giving up.
const applyRestaurantUpdate = (existingRestaurant, req) => {
  const {
    lat,
    lng,
    phone,
    email,
    deliveryRadiusKm,
    acceptOnlineOrders,
    isDeliveryAvailable,
    acceptCash,
    acceptCard,
    workingHours,
  } = req.body;

  const restaurantData = normalizeLocalizedBody(
    req.body,
    restaurantLocalizedFields,
    existingRestaurant,
  );

  if (restaurantData.name !== undefined)
    existingRestaurant.name = restaurantData.name;
  if (restaurantData.image !== undefined)
    existingRestaurant.image = restaurantData.image;
  if (restaurantData.description !== undefined)
    existingRestaurant.description = restaurantData.description;
  if (restaurantData.location !== undefined)
    existingRestaurant.location = restaurantData.location;
  if (lat !== undefined) existingRestaurant.lat = lat;
  if (lng !== undefined) existingRestaurant.lng = lng;
  if (phone !== undefined) existingRestaurant.phone = phone;
  if (email !== undefined) existingRestaurant.email = email;

  if (deliveryRadiusKm !== undefined)
    existingRestaurant.deliveryRadiusKm = Number(deliveryRadiusKm);
  if (acceptOnlineOrders !== undefined)
    existingRestaurant.acceptOnlineOrders = acceptOnlineOrders;
  if (isDeliveryAvailable !== undefined)
    existingRestaurant.isDeliveryAvailable = isDeliveryAvailable;
  if (acceptCash !== undefined) existingRestaurant.acceptCash = acceptCash;
  if (acceptCard !== undefined) existingRestaurant.acceptCard = acceptCard;

  if (workingHours !== undefined) {
    const error = validateWorkingHours(workingHours);
    if (error) return error;

    // Ensure all 7 days are always present to satisfy the model validator.
    // If the frontend sends fewer days, fill the missing ones with safe defaults.
    const ALL_DAYS = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const incoming = new Map(workingHours.map((h) => [h.day, h]));
    existingRestaurant.workingHours = ALL_DAYS.map(
      (day) =>
        incoming.get(day) || {
          day,
          open: "09:00",
          close: "23:00",
          isOpen: false,
        },
    );
  }

  return null;
};

export const updateMyRestaurant = asyncHandler(async (req, res, next) => {
  const MAX_ATTEMPTS = 3;
  let existingRestaurant = await Restaurant.findOne({ owner: req.user.id });

  if (!existingRestaurant) {
    return next(new appError(req.t("restaurant.noRestaurant"), 404));
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const validationError = applyRestaurantUpdate(existingRestaurant, req);
    if (validationError) return next(new appError(validationError, 400));

    try {
      await existingRestaurant.save();
      break; // saved cleanly, stop retrying
    } catch (err) {
      const isLastAttempt = attempt === MAX_ATTEMPTS;
      if (err.name !== "VersionError" || isLastAttempt) throw err;

      // Someone else's save (another section, another tab) landed in
      // between our read and our write. Re-fetch the fresh document
      // and re-apply this request's changes on top of it, then loop
      // around to try saving again.
      existingRestaurant = await Restaurant.findOne({ owner: req.user.id });
      if (!existingRestaurant) {
        return next(new appError(req.t("restaurant.noRestaurant"), 404));
      }
    }
  }

  // AI search-indexing is a best-effort background sync, not part of
  // what "saving the profile" means — the section is already
  // persisted at this point. Awaiting it here meant every save on
  // this page (location, delivery settings, hours...) sat blocked on
  // an external AI call for up to 60s (its request timeout) before
  // the "Saving..." button could ever resolve. safeIndexRestaurantById
  // already swallows its own errors and logs them, so firing it
  // without awaiting is safe — a slow/unreachable AI service no
  // longer holds up the user's save.
  indexRestaurantById(existingRestaurant._id).catch(() => {});

  res.status(200).json({
    success: true,
    message: req.t("restaurant.updated"),
    data: shouldLocalizeResponse(req)
      ? localizeObject(existingRestaurant, getRequestLanguage(req))
      : existingRestaurant,
  });
});

// GET /api/restaurants/:id/orders — seller sees their own orders,
// any admin/super-admin can view any restaurant's orders.
export const getRestaurantOrders = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  const isOwner = restaurant.owner?.toString() === req.user.id.toString();
  const isSuperAdmin = req.user.roles?.includes("super-admin");

  if (!isOwner && !isSuperAdmin) {
    return next(new appError(req.t("auth.unauthorized"), 403));
  }

  if (
    restaurant.subscriptionEndDate &&
    restaurant.subscriptionEndDate < new Date()
  ) {
    return next(new appError(req.t("restaurant.subscriptionExpired"), 403));
  }

  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 20, 100);

  // Order Credits purchases are stored as Orders too (same model/flow),
  // but they are not customer orders — keep them out of this list.
  const orderFilter = { restaurant: restaurant._id, orderType: "food_order" };

  const [orders, total] = await Promise.all([
    Order.find(orderFilter)
      .populate("user", "firstName lastName email phoneNumbers")
      .populate("items.product", "name price image")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(orderFilter),
  ]);

  res.status(200).json({
    success: true,
    page,
    totalPages: Math.ceil(total / limit),
    count: total,
    orders: localizeList(orders, getRequestLanguage(req)),
  });
});

// POST /api/restaurants/:id/order-limit-request
export const requestOrderLimitIncrease = asyncHandler(
  async (req, res, next) => {
    const restaurant = await Restaurant.findById(req.params.id);

    if (!restaurant) {
      return next(new appError(req.t("restaurant.notFound"), 404));
    }

    const isSuperAdmin = req.user?.roles?.includes("super-admin");

    if (
      !isSuperAdmin &&
      restaurant.owner.toString() !== req.user.id.toString()
    ) {
      return next(new appError(req.t("auth.unauthorized"), 403));
    }

    const { requestedIncrease } = req.body;

    if (
      !requestedIncrease ||
      typeof requestedIncrease !== "number" ||
      requestedIncrease <= 0 ||
      requestedIncrease % 100 !== 0
    ) {
      return next(
        new appError("Increase must be a positive multiple of 100", 400),
      );
    }

    const limitRequest = await OrderLimitRequest.create({
      restaurant: restaurant._id,
      user: req.user.id,
      requestedIncrease,
    });

    res.status(201).json({
      success: true,
      message: "Order limit increase requested successfully",
      data: limitRequest,
    });
  },
);

/* ──────────────────────────────────────────────
   ADMIN
   ────────────────────────────────────────────── */

// PUT /api/restaurants/:id — admin can update any restaurant
export const updateRestaurant = asyncHandler(async (req, res, next) => {
  const existingRestaurant = await Restaurant.findById(req.params.id);

  if (!existingRestaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  const isSuperAdmin = req.user.roles.includes("super-admin");
  if (!isSuperAdmin && existingRestaurant.owner.toString() !== req.user.id) {
    return next(new appError(req.t("restaurant.editOwnOnly"), 403));
  }

  // Strip seller-only and derived fields to prevent admin accidentally
  // overwriting business-model or computed fields.
  const {
    workingHours,
    rating,
    numReviews,
    owner, // ownership is never reassignable through this endpoint
    ...rest
  } = req.body;

  const updates = normalizeLocalizedBody(
    rest,
    restaurantLocalizedFields,
    existingRestaurant,
  );

  const restaurant = await Restaurant.findByIdAndUpdate(
    req.params.id,
    updates,
    { returnDocument: "after", runValidators: true },
  );

  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.updated"),
    data: shouldLocalizeResponse(req)
      ? localizeObject(restaurant, getRequestLanguage(req))
      : restaurant,
  });
});

// PATCH /api/restaurants/:id/status — admin approves/suspends a restaurant
export const updateRestaurantStatus = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  restaurant.status = req.body.status;
  await restaurant.save();

  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.updated"),
    data: shouldLocalizeResponse(req)
      ? localizeObject(restaurant, getRequestLanguage(req))
      : restaurant,
  });
});

// DELETE /api/restaurants/:id
export const deleteRestaurant = asyncHandler(async (req, res, next) => {
  const existingRestaurant = await Restaurant.findById(req.params.id);

  if (!existingRestaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  const isSuperAdmin = req.user.roles.includes("super-admin");

  if (!isSuperAdmin && existingRestaurant.owner.toString() !== req.user.id) {
    return next(new appError(req.t("restaurant.deleteOwnOnly"), 403));
  }

  await Restaurant.findByIdAndDelete(req.params.id);

  await removeRestaurantFromAiIndex(existingRestaurant._id);

  res.status(204).send();
});
