import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Restaurant from "../models/restaurant.model.js";
import Order from "../models/order.model.js";
import { initiatePayment } from "../services/paymob.service.js";
import { appError } from "../utils/appError.js";

// ── Order Credits System ──
// Single package for now, as requested: 100 Orders = 500 EGP.
// Kept as constants here so pricing can be changed in one place later
// (or turned into a real "plans" list without touching the flow).
const CREDIT_PACKAGE = {
  credits: 100,
  priceEGP: 500,
};

async function getOwnedRestaurantOrFail(userId, next) {
  const restaurant = await Restaurant.findOne({ owner: userId });
  if (!restaurant) {
    next(new appError("No restaurant profile found for this account", 404));
    return null;
  }
  return restaurant;
}

// GET /api/credits/status
// Powers the Navbar widget + Dashboard banner: current balance,
// threshold, and the one purchasable package.
export const getCreditsStatus = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const orderCredits = restaurant.orderCredits;
  const lowCreditsThreshold = restaurant.lowCreditsThreshold;

  res.status(200).json({
    success: true,
    data: {
      orderCredits,
      lowCreditsThreshold,
      isZero: orderCredits <= 0,
      isLow: orderCredits > 0 && orderCredits <= lowCreditsThreshold,
      package: {
        credits: CREDIT_PACKAGE.credits,
        priceEGP: CREDIT_PACKAGE.priceEGP,
        currency: "EGP",
      },
    },
  });
});

// POST /api/credits/purchase
// Creates a "credit_purchase" Order (reusing the existing Order model
// + Paymob flow) and returns a payment link. Crediting the restaurant
// only happens later, in webhook.controller.js, once Paymob confirms
// the payment actually succeeded — never here.
export const purchaseCredits = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const user = req.user;
  const phoneNumber =
    Array.isArray(user.phoneNumbers) && user.phoneNumbers.length > 0
      ? user.phoneNumbers[0]
      : null;

  if (!phoneNumber) {
    return next(
      new appError("Phone number is required on your account to purchase credits", 400)
    );
  }

  const session = await mongoose.startSession();
  let order;

  try {
    await session.withTransaction(async () => {
      order = new Order({
        user: user.id,
        restaurant: restaurant._id,
        orderType: "credit_purchase",
        creditsToAdd: CREDIT_PACKAGE.credits,
        customerName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Restaurant Owner",
        customerPhone: phoneNumber,
        address: "N/A — Order Credits purchase",
        items: [],
        totalAmount: CREDIT_PACKAGE.priceEGP,
        notes: `Order Credits purchase — ${CREDIT_PACKAGE.credits} orders`,
        paymentMethod: "card",
        status: "pending",
        // inventoryStatus is irrelevant for this order type (no stock
        // involved) — left at its schema default and never read for
        // credit_purchase orders in webhook.controller.js.
        timeline: [{ status: "New", time: new Date() }],
      });

      await order.save({ session });
    });
  } catch (error) {
    return next(new appError("Unable to start credits purchase at the moment", 500));
  } finally {
    await session.endSession();
  }

  const billingData = {
    first_name: user.firstName || "NA",
    last_name: user.lastName || "NA",
    email: user.email,
    phone_number: phoneNumber,
  };

  let paymentUrl;

  try {
    const result = await initiatePayment({
      amountCents: CREDIT_PACKAGE.priceEGP * 100,
      billingData,
      merchant_order_id: order._id.toString(),
    });

    paymentUrl = result.paymentUrl;

    order.paymobOrderId = String(result.paymobOrderId);
    order.paymentToken = result.clientSecret;

    await order.save();
  } catch (error) {
    console.error("Paymob Error (credits purchase):", error.response?.data || error.message);

    order.status = "failed";
    await order.save();

    return next(new appError("Payment gateway error", 500));
  }

  res.status(200).json({
    success: true,
    message: "Payment initiated",
    orderId: order._id,
    paymentUrl,
    package: CREDIT_PACKAGE,
  });
});

// GET /api/credits/history
// Simple, read-only list of past credit purchases for this restaurant.
export const getCreditsHistory = asyncHandler(async (req, res, next) => {
  const restaurant = await getOwnedRestaurantOrFail(req.user.id, next);
  if (!restaurant) return;

  const history = await Order.find({
    restaurant: restaurant._id,
    orderType: "credit_purchase",
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .select("creditsToAdd totalAmount status createdAt paidAt");

  res.status(200).json({ success: true, data: history });
});
