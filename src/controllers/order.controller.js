import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Cart from "../models/cart.model.js";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import Review from "../models/review.model.js";
import { appError } from "../utils/appError.js";
import {
  getRequestLanguage,
  localizeList,
  localizeObject,
} from "../utils/localize.js";
import {
  ORDER_STATUS,
  ORDER_STATUS_FLOW,
  normalizeOrderStatus,
} from "../utils/orderStatus.js";
import { createOrderNotification } from "./notification.controller.js";
import { createCashOrder } from "../services/orderCheckout.service.js";

/* ──────────────────────────────────────────────
   CUSTOMER
   ────────────────────────────────────────────── */

export const createOrder = async (req, res, next) => {
  try {
    const {
      customerName,
      customerPhone,
      address,
      items,
      notes,
      restaurant,
      currency,
    } = req.body;

    const order = await createCashOrder({
      userId: req.user.id,
      customerName,
      customerPhone,
      address,
      rawItems: items,
      restaurantId: restaurant || null,
      notes,
      currency: currency || "EGP",
      t: req.t,
    });

    await createOrderNotification({
      user: req.user.id,
      order: order._id,
      status: ORDER_STATUS.CONFIRMED,
    });

    res.status(201).json({
      message: req.t("order.created"),
      order: localizeObject(order, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};

export const confirmCartOrder = async (req, res, next) => {
  try {
    const cart = await Cart.findOne({ user: req.user.id });

    if (!cart || cart.items.length === 0) {
      return next(new appError(req.t("cart.empty"), 400));
    }

    const customerPhone = req.body.customerPhone || req.user.phoneNumbers?.[0];
    const address = req.body.address || req.user.addresses?.[0];
    const customerName =
      `${req.user.firstName || ""} ${req.user.lastName || ""}`.trim() ||
      "Customer";

    const order = await createCashOrder({
      userId: req.user.id,
      customerName,
      customerPhone,
      address,
      rawItems: cart.items.map((item) => ({
        product: item.product,
        quantity: item.quantity,
      })),
      notes: req.body.notes,
      currency: req.body.currency || "EGP",
      clearCart: true,
      t: req.t,
    });

    await createOrderNotification({
      user: req.user.id,
      order: order._id,
      status: ORDER_STATUS.CONFIRMED,
    });

    res.status(201).json({
      message: req.t("order.created"),
      order: localizeObject(order, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};

// GET /orders/my
export const getMyOrders = async (req, res, next) => {
  try {
    // Order Credits purchases live in this same collection but aren't
    // customer food orders — excluded from the customer's own history.
    // "_id: 1" as a tie-breaker keeps ordering stable when multiple
    // orders share the exact same createdAt timestamp.
    const orders = await Order.find({
      user: req.user.id,
      orderType: "food_order",
    })
      .populate("restaurant", "name image")
      .sort({ createdAt: -1, _id: 1 });

    const reviewedOrders = await Review.find({
      order: { $in: orders.map((order) => order._id) },
    }).select("order");
    const reviewedOrderIds = new Set(
      reviewedOrders.map((review) => review.order.toString()),
    );
    const localizedOrders = localizeList(orders, getRequestLanguage(req));

    res.status(200).json({
      orders: localizedOrders.map((order) => ({
        ...order,
        hasReview: reviewedOrderIds.has(order._id.toString()),
      })),
    });
  } catch (err) {
    next(err);
  }
};

// GET /orders/:id
// Role-aware:
//   customer → only their own orders
//   seller   → any order that belongs to their restaurant
//   admin    → any order
export const getOrderById = async (req, res, next) => {
  try {
    const roles = req.user.roles || [];
    let order;

    if (roles.includes("super-admin")) {
      order = await Order.findById(req.params.id)
        .populate("user", "firstName lastName email phoneNumbers")
        .populate("restaurant")
        .populate("items.product");
    } else if (roles.includes("seller") || roles.includes("admin")) {
      // Make sure the seller actually owns the restaurant this order
      // belongs to — don't allow viewing another restaurant's orders.
      const restaurant = await Restaurant.findOne({ owner: req.user.id });

      if (!restaurant) {
        return next(new appError(req.t("restaurant.noRestaurant"), 404));
      }

      order = await Order.findOne({
        _id: req.params.id,
        restaurant: restaurant._id,
      })
        .populate("user", "firstName lastName email phoneNumbers")
        .populate("restaurant")
        .populate("items.product");
    } else {
      // Regular customer — only their own orders.
      order = await Order.findOne({ _id: req.params.id, user: req.user.id })
        .populate("restaurant")
        .populate("items.product");
    }

    if (!order) {
      return next(new appError(req.t("order.notFound"), 404));
    }

    res
      .status(200)
      .json({ order: localizeObject(order, getRequestLanguage(req)) });
  } catch (err) {
    next(err);
  }
};

// GET /orders (admin/super-admin)
export const getAllOrders = async (req, res, next) => {
  try {
    // Order Credits purchases are excluded — admin sees real customer
    // orders here; credits purchases can be inspected via
    // GET /api/credits/history if ever needed.
    const filter = { orderType: "food_order" };
    const isSuperAdmin = req.user.roles?.includes("super-admin");

    if (!isSuperAdmin) {
      const restaurant = await Restaurant.findOne({ owner: req.user.id });
      if (!restaurant) {
        return next(new appError(req.t("restaurant.noRestaurant"), 404));
      }
      filter.restaurant = restaurant._id;
    } else if (req.query.restaurant) {
      if (!mongoose.Types.ObjectId.isValid(req.query.restaurant)) {
        return res.status(200).json({
          success: true,
          page: 1,
          totalPages: 0,
          totalOrders: 0,
          orders: [],
        });
      }
      filter.restaurant = req.query.restaurant;
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [orders, totalOrders] = await Promise.all([
      Order.find(filter)
        .populate("user", "firstName lastName email")
        .populate("restaurant")
        .populate("items.product")
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    res.status(200).json({
      orders: localizeList(orders, getRequestLanguage(req)),
      totalOrders,
      currentPage: page,
      totalPages: Math.ceil(totalOrders / limit),
    });
  } catch (err) {
    next(err);
  }
};

// PATCH /orders/:id/cancel
export const cancelOrder = async (req, res, next) => {
  try {
    const isSuperAdmin = req.user?.roles?.includes("super-admin");

    const query = isSuperAdmin
      ? { _id: req.params.id }
      : { _id: req.params.id, user: req.user.id };

    const order = await Order.findOne(query);

    if (!order) {
      return next(new appError(req.t("order.notFound"), 404));
    }

    if (!isSuperAdmin && order.status === "paid") {
      return next(new appError(req.t("order.paidCannotCancel"), 400));
    }

    if (
      !isSuperAdmin &&
      order.paymentMethod === "card" &&
      order.status === "pending"
    ) {
      return next(new appError(req.t("payment.processingCannotCancel"), 409));
    }

    if (normalizeOrderStatus(order.orderStatus) === ORDER_STATUS.CANCELLED) {
      return next(new appError(req.t("order.cannotUpdateCancelled"), 400));
    }

    order.status = "cancelled";
    order.orderStatus = ORDER_STATUS.CANCELLED;
    order.timeline.push({ status: ORDER_STATUS.CANCELLED, time: new Date() });

    // Restore stock only when the order had actually been fulfilled and
    // stock was already deducted after successful payment.
    if (order.inventoryStatus === "deducted") {
      for (const item of order.items) {
        try {
          await Product.findByIdAndUpdate(item.product, {
            $inc: { stock: item.quantity },
          });
        } catch (err) {
          console.error("STOCK RESTORE ON CANCEL ERROR =>", err);
        }
      }

      order.inventoryStatus = "restored";
    }

    await order.save();

    res.status(200).json({
      message: req.t("order.cancelled"),
      order: localizeObject(order, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};

/* ──────────────────────────────────────────────
   SELLER — fulfilment status only
   ────────────────────────────────────────────── */

// PATCH /orders/:id/fulfil
// Powers the dashboard's Accept / Reject / status-update buttons.
// Sellers can ONLY change orderStatus (kitchen → delivery lifecycle).
// They cannot touch payment status — that remains admin-only.
export const updateFulfilmentStatus = async (req, res, next) => {
  try {
    const { orderStatus } = req.body;

    if (!orderStatus) {
      return next(new appError(req.t("order.statusRequired"), 400));
    }

    const normalizedRequestedOrderStatus = normalizeOrderStatus(orderStatus);

    if (!ORDER_STATUS_FLOW.includes(normalizedRequestedOrderStatus)) {
      return next(new appError(req.t("order.invalidOrderStatus"), 400));
    }

    const roles = req.user.roles || [];
    const isSuperAdmin = roles.includes("super-admin");
    let query = { _id: req.params.id };

    if (!isSuperAdmin) {
      const restaurant = await Restaurant.findOne({ owner: req.user.id });
      if (!restaurant) {
        return next(new appError(req.t("restaurant.noRestaurant"), 404));
      }
      query.restaurant = restaurant._id;
    }

    const order = await Order.findOne(query);

    if (!order) {
      return next(new appError(req.t("order.notFound"), 404));
    }

    if (normalizeOrderStatus(order.orderStatus) === ORDER_STATUS.CANCELLED) {
      return next(new appError(req.t("order.cannotUpdateCancelled"), 400));
    }

    if (
      normalizedRequestedOrderStatus === normalizeOrderStatus(order.orderStatus)
    ) {
      return next(new appError(req.t("order.alreadyInStatus"), 400));
    }

    const currentIndex = ORDER_STATUS_FLOW.indexOf(
      normalizeOrderStatus(order.orderStatus),
    );
    const newIndex = ORDER_STATUS_FLOW.indexOf(normalizedRequestedOrderStatus);

    // Allow jumping to Cancelled from anywhere; block all other backward moves.
    if (
      newIndex < currentIndex &&
      normalizedRequestedOrderStatus !== ORDER_STATUS.CANCELLED
    ) {
      return next(new appError(req.t("order.cannotMoveBackward"), 400));
    }

    order.orderStatus = normalizedRequestedOrderStatus;
    order.timeline.push({
      status: normalizedRequestedOrderStatus,
      time: new Date(),
    });

    // Delivering confirms payment for cash-on-delivery orders.
    if (normalizedRequestedOrderStatus === ORDER_STATUS.DELIVERED) {
      order.status = "paid";
      order.paidAt = new Date();
    }

    if (normalizedRequestedOrderStatus === ORDER_STATUS.CANCELLED) {
      order.status = "cancelled";
    }

    await order.save();

    await createOrderNotification({
      user: order.user,
      order: order._id,
      status: normalizedRequestedOrderStatus,
    });

    res.status(200).json({
      message: req.t("order.statusUpdated"),
      order: localizeObject(order, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};

/* ──────────────────────────────────────────────
   ADMIN — full control
   ────────────────────────────────────────────── */

// PATCH /orders/:id/status
// Admin can update both payment status AND orderStatus.
// NOTE: "paid" is intentionally NOT an allowed manual payment status
// here — payment confirmation is meant to come exclusively from the
// Paymob webhook (see webhook.controller.js), so an admin can't
// accidentally (or manually) mark an unpaid order as paid outside
// that flow. Admins can still force a customer-facing "Delivered"
// state via orderStatus, which for cash-on-delivery orders already
// flips status to "paid" further down.
export const updateOrderStatus = async (req, res, next) => {
  try {
    const { status, orderStatus } = req.body;

    const allowedPaymentStatuses = ["failed", "refunded", "cancelled"];

    const order = await Order.findById(req.params.id);

    if (!order) {
      return next(new appError(req.t("order.notFound"), 404));
    }

    if (
      order.status === "cancelled" ||
      normalizeOrderStatus(order.orderStatus) === ORDER_STATUS.CANCELLED
    ) {
      return next(new appError(req.t("order.cannotUpdateCancelled"), 400));
    }

    if (!status && !orderStatus) {
      return next(new appError(req.t("order.statusRequired"), 400));
    }

    if (status && !allowedPaymentStatuses.includes(status)) {
      return next(new appError(req.t("order.invalidPaymentStatus"), 400));
    }

    const normalizedRequestedOrderStatus = orderStatus
      ? normalizeOrderStatus(orderStatus)
      : null;

    if (normalizedRequestedOrderStatus) {
      if (!ORDER_STATUS_FLOW.includes(normalizedRequestedOrderStatus)) {
        return next(new appError(req.t("order.invalidOrderStatus"), 400));
      }

      if (
        normalizedRequestedOrderStatus ===
        normalizeOrderStatus(order.orderStatus)
      ) {
        return next(new appError(req.t("order.alreadyInStatus"), 400));
      }

      const currentIndex = ORDER_STATUS_FLOW.indexOf(
        normalizeOrderStatus(order.orderStatus),
      );
      const newIndex = ORDER_STATUS_FLOW.indexOf(
        normalizedRequestedOrderStatus,
      );

      if (
        newIndex < currentIndex &&
        normalizedRequestedOrderStatus !== ORDER_STATUS.CANCELLED
      ) {
        return next(new appError(req.t("order.cannotMoveBackward"), 400));
      }
    }

    if (status) {
      order.status = status;
    }

    if (status === "cancelled") {
      order.status = "cancelled";
      order.orderStatus = ORDER_STATUS.CANCELLED;
      order.timeline.push({ status: ORDER_STATUS.CANCELLED, time: new Date() });
    }

    if (normalizedRequestedOrderStatus) {
      order.orderStatus = normalizedRequestedOrderStatus;
      order.timeline.push({
        status: normalizedRequestedOrderStatus,
        time: new Date(),
      });
    }

    if (normalizedRequestedOrderStatus === ORDER_STATUS.DELIVERED) {
      order.status = "paid";
      order.paidAt = new Date();
    }

    await order.save();

    if (normalizedRequestedOrderStatus) {
      await createOrderNotification({
        user: order.user,
        order: order._id,
        status: normalizedRequestedOrderStatus,
      });
    }

    res.status(200).json({
      message: req.t("order.statusUpdated"),
      order: localizeObject(order, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};
