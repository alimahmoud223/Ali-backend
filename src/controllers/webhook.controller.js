import mongoose from "mongoose";
import Cart from "../models/cart.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import { verifyHmac } from "../services/paymob.service.js";
import { appError } from "../utils/appError.js";
import { createOrderNotification } from "./notification.controller.js";


function isTrue(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

function buildOrderLookup(paymobOrderId, merchantOrderId) {
  const conditions = [];

  if (paymobOrderId !== undefined && paymobOrderId !== null) {
    conditions.push({ paymobOrderId: String(paymobOrderId) });
  }

  if (mongoose.Types.ObjectId.isValid(String(merchantOrderId || ""))) {
    conditions.push({ _id: merchantOrderId });
  }

  return conditions.length ? { $or: conditions } : null;
}

export const paymobWebhook = async (req, res) => {
  const transaction = req.body?.obj || req.body;

  if (!transaction) {
    return res.status(400).json({ message: req.t("webhook.invalidPayload") });
  }

  const { hmac } = req.query;
  if (!hmac || !verifyHmac(transaction, hmac)) {
    return res.status(401).json({ message: req.t("webhook.invalidHmac") });
  }

  const lookup = buildOrderLookup(
    transaction.order?.id,
    transaction.order?.merchant_order_id,
  );

  if (!lookup) {
    return res.status(400).json({ message: req.t("webhook.invalidPayload") });
  }

  const session = await mongoose.startSession();
  let processedOrder;
  let notificationPayload = null;

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne(lookup).session(session);

      if (!order) {
        throw new appError(req.t("order.notFound"), 404);
      }

      order.paymobTransactionId = String(transaction.id || "");

      if (isTrue(transaction.is_refunded)) {
        order.status = "refunded";
        await order.save({ session });
        processedOrder = order;
        return;
      }

      if (!isTrue(transaction.success)) {
        if (order.status !== "paid" && order.status !== "refunded") {
          order.status = "failed";
          await order.save({ session });
        }
        processedOrder = order;
        return;
      }

      if (order.status === "paid") {
        processedOrder = order;
        return;
      }

      if (order.status === "cancelled") {
        throw new appError(req.t("payment.cancelledOrderPaid"), 409);
      }

      if (order.orderType === "credit_purchase") {
        if (!order.creditsApplied) {
          const restaurant = await Restaurant.findByIdAndUpdate(
            order.restaurant,
            { $inc: { orderCredits: order.creditsToAdd } },
            { returnDocument: "after", session },
          );

          if (!restaurant) {
            throw new appError(req.t("restaurant.notFound"), 404);
          }

          order.creditsApplied = true;
        }
      } else if (order.inventoryStatus !== "deducted") {
        const restaurant = await Restaurant.findOneAndUpdate(
          {
            _id: order.restaurant,
            status: "active",
            orderCredits: { $gt: 0 },
          },
          { $inc: { orderCredits: -1 } },
          { returnDocument: "after", session },
        );

        if (!restaurant) {
          throw new appError(req.t("restaurant.noOrderCredits"), 409);
        }

        for (const item of order.items) {
          const updatedProduct = await Product.findOneAndUpdate(
            {
              _id: item.product,
              restaurant: order.restaurant,
              isAvailable: true,
              stock: { $gte: item.quantity },
            },
            { $inc: { stock: -item.quantity } },
            { returnDocument: "after", session },
          );

          if (!updatedProduct) {
            throw new appError(req.t("product.unavailableAtPayment"), 409);
          }
        }

        await Cart.updateOne(
          { user: order.user },
          {
            $pull: {
              items: {
                product: { $in: order.items.map((item) => item.product) },
              },
            },
          },
          { session },
        );

        order.inventoryStatus = "deducted";
      }

      order.status = "paid";
      order.paidAt = order.paidAt || new Date();
      await order.save({ session });
      processedOrder = order;

      if (order.orderType === "food_order") {
        notificationPayload = {
          user: order.user,
          order: order._id,
          status: order.orderStatus,
        };
      }
    });

    if (notificationPayload) {
      try {
        await createOrderNotification(notificationPayload);
      } catch (notificationError) {
        console.error("Payment notification creation failed:", notificationError.message);
      }
    }

    return res.status(200).json({
      message: req.t("webhook.processed"),
      orderId: processedOrder._id,
      status: processedOrder.status,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      message:
        error.statusCode || process.env.NODE_ENV !== "production"
          ? error.message
          : req.t("common.somethingWentWrong"),
    });
  } finally {
    await session.endSession();
  }
};
