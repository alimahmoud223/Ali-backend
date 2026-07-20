import Order from "../models/order.model.js";
import { initiatePayment } from "../services/paymob.service.js";
import { prepareOrderCheckout } from "../services/orderCheckout.service.js";
import { appError } from "../utils/appError.js";
import {
  getRequestLanguage,
  localizeObject,
} from "../utils/localize.js";
import { ORDER_STATUS } from "../utils/orderStatus.js";

function getPaymobRedirectUrl(req, orderId) {
  const fallbackOrigin = req.get("origin") || `${req.protocol}://${req.get("host")}`;
  const baseUrl = process.env.PAYMOB_REDIRECTION_URL || `${fallbackOrigin}/payment/result`;
  const redirectUrl = new URL(baseUrl);
  redirectUrl.searchParams.set("orderId", orderId.toString());
  return redirectUrl.toString();
}

function getCustomerDetails(user, submittedAddress) {
  const phoneNumber = Array.isArray(user.phoneNumbers)
    ? user.phoneNumbers.find((phone) => typeof phone === "string" && phone.trim())
    : null;
  const savedAddress = Array.isArray(user.addresses)
    ? user.addresses.find((address) => typeof address === "string" && address.trim())
    : null;

  return {
    customerName:
      `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Customer",
    customerPhone: phoneNumber?.trim() || "",
    address:
      (typeof submittedAddress === "string" ? submittedAddress.trim() : "") ||
      savedAddress?.trim() ||
      "",
  };
}

export const createPayment = async (req, res, next) => {
  let order;

  try {
    const { items, notes, address } = req.body;
    const customer = getCustomerDetails(req.user, address);

    if (!customer.customerPhone) {
      return next(new appError(req.t("payment.phoneRequired"), 400));
    }
    if (!customer.address) {
      return next(new appError(req.t("payment.addressRequired"), 400));
    }

    const prepared = await prepareOrderCheckout({
      rawItems: items,
      paymentMethod: "card",
      t: req.t,
    });

    order = await Order.create({
      user: req.user.id,
      restaurant: prepared.restaurantId,
      customerName: customer.customerName,
      customerPhone: customer.customerPhone,
      address: customer.address,
      items: prepared.items,
      subtotal: prepared.totals.subtotal,
      deliveryFee: prepared.totals.deliveryFee,
      tax: prepared.totals.tax,
      totalAmount: prepared.totals.total,
      currency: "EGP",
      notes: typeof notes === "string" ? notes.trim() : "",
      paymentMethod: "card",
      status: "pending",
      orderStatus: ORDER_STATUS.CONFIRMED,
      inventoryStatus: "pending",
      timeline: [{ status: ORDER_STATUS.CONFIRMED }],
    });

    const result = await initiatePayment({
      amountCents: Math.round(prepared.totals.total * 100),
      billingData: {
        first_name: req.user.firstName || "NA",
        last_name: req.user.lastName || "NA",
        email: req.user.email,
        phone_number: customer.customerPhone,
      },
      merchant_order_id: order._id.toString(),
      notificationUrl: process.env.PAYMOB_NOTIFICATION_URL,
      redirectionUrl: getPaymobRedirectUrl(req, order._id),
    });

    order.paymobOrderId = String(result.paymobOrderId);
    order.paymentToken = result.clientSecret;
    await order.save();

    res.status(200).json({
      message: req.t("payment.initiated"),
      orderId: order._id,
      orderNumber: order.orderNumber,
      paymentUrl: result.paymentUrl,
    });
  } catch (error) {
    if (order && order.status === "pending" && !error.statusCode) {
      try {
        order.status = "failed";
        await order.save();
      } catch (saveError) {
        console.error("Payment order status update failed:", saveError.message);
      }
    }

    if (error.statusCode || ["ValidationError", "CastError"].includes(error.name)) {
      return next(error);
    }

    console.error("Payment initiation failed:", error.response?.data || error.message);
    return next(new appError(req.t("payment.gatewayError"), 502));
  }
};

export const getPaymentStatus = async (req, res, next) => {
  try {
    const order = await Order.findOne({
      _id: req.params.orderId,
      user: req.user.id,
      orderType: "food_order",
    })
      .populate("restaurant")
      .populate("items.product");

    if (!order) {
      return next(new appError(req.t("order.notFound"), 404));
    }

    const localizedOrder = localizeObject(order, getRequestLanguage(req));

    res.status(200).json({
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentMethod: order.paymentMethod,
      orderStatus: order.orderStatus,
      totalAmount: order.totalAmount,
      paymobOrderId: order.paymobOrderId,
      paymobTransactionId: order.paymobTransactionId,
      createdAt: order.createdAt,
      items: localizedOrder.items,
      restaurant: localizedOrder.restaurant,
    });
  } catch (error) {
    next(error);
  }
};
