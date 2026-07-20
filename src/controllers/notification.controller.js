import asyncHandler from "express-async-handler";
import Notification from "../models/notification.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import { appError } from "../utils/appError.js";
import { ORDER_STATUS } from "../utils/orderStatus.js";
import { localizedValue, getRequestLanguage } from "../utils/localize.js";

/* ──────────────────────────────────────────────
   CUSTOMER — personal per-user notifications
   Powers the home page notification bell (order status updates).
   Mounted at /notifications (see routes/notification.route.js).
   ────────────────────────────────────────────── */

export async function createOrderNotification({ user, order, status }) {
  return Notification.create({
    user,
    order,
    status,
    title: "Order update",
    message: `Your order status is now ${status}.`,
  });
}

// GET /notifications
export const getMyNotifications = async (req, res, next) => {
  try {
    const notifications = await Notification.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);
    const unreadCount = await Notification.countDocuments({
      user: req.user.id,
      read: false,
    });

    res.status(200).json({ notifications, unreadCount });
  } catch (err) {
    next(err);
  }
};

// PATCH /notifications/:id/read
export const markNotificationRead = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { read: true },
      { returnDocument: "after" },
    );
    const unreadCount = await Notification.countDocuments({
      user: req.user.id,
      read: false,
    });

    res.status(200).json({ notification, unreadCount });
  } catch (err) {
    next(err);
  }
};

// PATCH /notifications/read-all
export const markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.updateMany(
      { user: req.user.id, read: false },
      { read: true },
    );

    res.status(200).json({ unreadCount: 0 });
  } catch (err) {
    next(err);
  }
};

/* ──────────────────────────────────────────────
   RESTAURANT DASHBOARD — polling-based summary
   No sockets involved — the dashboard calls GET /summary on an
   interval and compares counts itself to decide whether to toast.
   Mounted at /api/notifications (see routes/notification.routes.js),
   restricted to the restaurant owner (seller / admin / super-admin —
   see restaurant.controller.js validOwnerRoles for why all three).
   ────────────────────────────────────────────── */

async function getOwnedRestaurantOrFail(userId, next) {
  const restaurant = await Restaurant.findOne({ owner: userId });
  if (!restaurant) {
    next(new appError("No restaurant is linked to your account", 404));
    return null;
  }
  return restaurant;
}

// GET /api/notifications/summary
export const getNotificationsSummary = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const lang = getRequestLanguage(req);

  const [newOrders, lowStockProducts] = await Promise.all([
    // New orders the admin hasn't opened/acknowledged yet.
    // Order Credits purchases share this collection but are never a
    // "new order" the kitchen needs to see — excluded here.
    // Uses ORDER_STATUS.CONFIRMED ("Order Confirmed") — the status every
    // freshly created order starts with (see order.controller.js) —
    // instead of the legacy "New" string, so this stays in sync with
    // how orders are actually created today.
    Order.find({
      restaurant: restaurant._id,
      orderType: "food_order",
      orderStatus: ORDER_STATUS.CONFIRMED,
      seenByAdmin: false,
      $or: [
        { paymentMethod: "cash" },
        { paymentMethod: "card", status: "paid" },
        { paymentMethod: { $exists: false }, paymobOrderId: null },
        { paymentMethod: { $exists: false }, status: "paid" },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .select("orderNumber customerName totalAmount createdAt"),

    // Products at or below their own low-stock threshold.
    Product.find({
      restaurant: restaurant._id,
      isAvailable: true,
      $expr: { $lte: ["$stock", "$lowStockThreshold"] },
    })
      .sort({ stock: 1 })
      .select("name stock lowStockThreshold image"),
  ]);

  res.status(200).json({
    newOrdersCount: newOrders.length,
    newOrders,
    lowStockCount: lowStockProducts.length,
    lowStockProducts: lowStockProducts.map((p) => {
      const obj = p.toObject();
      return { ...obj, name: localizedValue(obj.name, lang) };
    }),
  });
});

// PATCH /api/notifications/orders/:id/seen
// Called when the admin opens an order from the dashboard — clears
// it from the "new order" badge/list without touching its fulfilment
// status (orderStatus stays exactly as it was).
export const markOrderSeen = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, restaurant: restaurant._id },
    { seenByAdmin: true },
    { returnDocument: "after" },
  ).select("_id seenByAdmin");

  if (!order) return next(new appError("Order not found", 404));

  res.status(200).json({ message: "Order marked as seen", order });
});

// PATCH /api/notifications/orders/seen-all
// "Mark all as read" action on the notification bell.
export const markAllOrdersSeen = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  await Order.updateMany(
    { restaurant: restaurant._id, seenByAdmin: false },
    { seenByAdmin: true },
  );

  res.status(200).json({ message: "All orders marked as seen" });
});
