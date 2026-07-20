import mongoose from "mongoose";
import Cart from "../models/cart.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import { appError } from "../utils/appError.js";
import { toLocalizedValue } from "../utils/localizedFields.js";
import { calculateOrderTotals } from "../utils/pricing.js";
import { ORDER_STATUS } from "../utils/orderStatus.js";

const cairoDayFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  timeZone: "Africa/Cairo",
});

const cairoTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Africa/Cairo",
});

function translated(t, key, fallback, params = {}) {
  if (typeof t !== "function") return fallback;
  const value = t(key, params);
  return value && value !== key ? value : fallback;
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || "").split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function isRestaurantOpen(restaurant, now = new Date()) {
  if (!Array.isArray(restaurant.workingHours) || restaurant.workingHours.length === 0) {
    return true;
  }

  const day = cairoDayFormatter.format(now);
  const hours = restaurant.workingHours.find((entry) => entry.day === day);
  if (!hours?.isOpen) return false;

  const current = timeToMinutes(cairoTimeFormatter.format(now));
  const opening = timeToMinutes(hours.open);
  const closing = timeToMinutes(hours.close);

  if (current === null || opening === null || closing === null) return false;
  if (closing >= opening) return current >= opening && current <= closing;
  return current >= opening || current <= closing;
}

function normalizeRawItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new appError("Order items are required", 400);
  }

  const quantities = new Map();

  for (const rawItem of rawItems) {
    const productId = String(rawItem?.product?._id || rawItem?.product || "");
    const quantity = Number(rawItem?.quantity);

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      throw new appError("Invalid product id", 400);
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new appError("Quantity must be a positive integer", 400);
    }

    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }

  return [...quantities.entries()].map(([product, quantity]) => ({
    product,
    quantity,
  }));
}

function validateCustomerDetails({ customerName, customerPhone, address }, t) {
  if (!customerName?.trim() || !customerPhone?.trim() || !address?.trim()) {
    throw new appError(
      translated(t, "order.missingRequiredFields", "Name, phone number, and address are required"),
      400,
    );
  }

  if (!/^01[0125][0-9]{8}$/.test(customerPhone.trim())) {
    throw new appError("A valid Egyptian mobile number is required", 400);
  }
}

function validateRestaurant(restaurant, paymentMethod, t) {
  if (!restaurant) {
    throw new appError(translated(t, "restaurant.notFound", "Restaurant not found"), 404);
  }
  if (restaurant.status !== "active") {
    throw new appError(
      translated(t, "restaurant.notAcceptingOrders", "Restaurant is not accepting orders"),
      400,
    );
  }
  if (restaurant.subscriptionEndDate && restaurant.subscriptionEndDate < new Date()) {
    throw new appError(
      translated(t, "restaurant.subscriptionExpired", "Restaurant subscription has expired"),
      403,
    );
  }
  if (restaurant.acceptOnlineOrders === false || restaurant.isDeliveryAvailable === false) {
    throw new appError(
      translated(t, "restaurant.notAcceptingOrders", "Restaurant is not accepting online orders"),
      400,
    );
  }
  if (paymentMethod === "cash" && restaurant.acceptCash === false) {
    throw new appError("This restaurant does not accept cash payments", 400);
  }
  if (paymentMethod === "card" && restaurant.acceptCard === false) {
    throw new appError("This restaurant does not accept card payments", 400);
  }
  if (!isRestaurantOpen(restaurant)) {
    throw new appError(translated(t, "restaurant.closed", "Restaurant is currently closed"), 400);
  }
  if (restaurant.orderCredits <= 0) {
    throw new appError(
      translated(t, "restaurant.noOrderCredits", "Restaurant cannot receive more orders right now"),
      409,
    );
  }
}

export async function prepareOrderCheckout({
  rawItems,
  restaurantId = null,
  paymentMethod = "cash",
  t,
}) {
  const normalizedItems = normalizeRawItems(rawItems);
  const products = await Product.find({
    _id: { $in: normalizedItems.map((item) => item.product) },
  });

  if (products.length !== normalizedItems.length) {
    throw new appError(translated(t, "product.notFound", "Product not found"), 404);
  }

  const productById = new Map(products.map((product) => [product._id.toString(), product]));
  let resolvedRestaurantId = restaurantId ? String(restaurantId) : null;
  const orderItems = [];

  for (const rawItem of normalizedItems) {
    const product = productById.get(rawItem.product);

    if (!product.isAvailable || product.stock < 1) {
      throw new appError(
        translated(t, "product.unavailable", "A selected product is unavailable"),
        400,
      );
    }
    if (product.stock < rawItem.quantity) {
      throw new appError(
        translated(t, "product.onlyStockAvailable", `Only ${product.stock} items are available`, {
          stock: product.stock,
        }),
        400,
      );
    }
    if (!product.restaurant) {
      throw new appError(
        translated(t, "restaurant.productNotLinked", "Product is not linked to a restaurant"),
        400,
      );
    }

    const productRestaurantId = product.restaurant.toString();
    if (!resolvedRestaurantId) resolvedRestaurantId = productRestaurantId;
    if (resolvedRestaurantId !== productRestaurantId) {
      throw new appError(
        translated(t, "restaurant.oneRestaurantOnly", "All order items must be from one restaurant"),
        400,
      );
    }

    orderItems.push({
      product: product._id,
      name: toLocalizedValue(product.name),
      quantity: rawItem.quantity,
      price: product.price,
    });
  }

  const restaurant = await Restaurant.findById(resolvedRestaurantId);
  validateRestaurant(restaurant, paymentMethod, t);

  return {
    restaurant,
    restaurantId: restaurant._id,
    items: orderItems,
    totals: calculateOrderTotals(orderItems),
  };
}

export async function createCashOrder({
  userId,
  customerName,
  customerPhone,
  address,
  rawItems,
  restaurantId = null,
  notes = "",
  currency = "EGP",
  clearCart = false,
  t,
}) {
  validateCustomerDetails({ customerName, customerPhone, address }, t);

  const prepared = await prepareOrderCheckout({
    rawItems,
    restaurantId,
    paymentMethod: "cash",
    t,
  });

  const session = await mongoose.startSession();
  let createdOrder;

  try {
    await session.withTransaction(async () => {
      const restaurant = await Restaurant.findOneAndUpdate(
        {
          _id: prepared.restaurantId,
          status: "active",
          orderCredits: { $gt: 0 },
        },
        { $inc: { orderCredits: -1 } },
        { returnDocument: "after", session },
      );

      if (!restaurant) {
        throw new appError(
          translated(t, "restaurant.noOrderCredits", "Restaurant cannot receive more orders right now"),
          409,
        );
      }

      for (const item of prepared.items) {
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: item.product,
            restaurant: prepared.restaurantId,
            isAvailable: true,
            stock: { $gte: item.quantity },
          },
          { $inc: { stock: -item.quantity } },
          { returnDocument: "after", session },
        );

        if (!updatedProduct) {
          throw new appError(
            translated(t, "product.unavailable", "A selected product is no longer available"),
            409,
          );
        }
      }

      const [order] = await Order.create(
        [
          {
            user: userId,
            restaurant: prepared.restaurantId,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            address: address.trim(),
            items: prepared.items,
            subtotal: prepared.totals.subtotal,
            deliveryFee: prepared.totals.deliveryFee,
            tax: prepared.totals.tax,
            totalAmount: prepared.totals.total,
            currency,
            notes: notes?.trim() || "",
            paymentMethod: "cash",
            status: "pending",
            orderStatus: ORDER_STATUS.CONFIRMED,
            inventoryStatus: "deducted",
            timeline: [{ status: ORDER_STATUS.CONFIRMED }],
          },
        ],
        { session },
      );

      if (clearCart) {
        await Cart.updateOne(
          { user: userId },
          { $set: { items: [] } },
          { session },
        );
      }

      createdOrder = order;
    });
  } finally {
    await session.endSession();
  }

  await createdOrder.populate([{ path: "restaurant" }, { path: "items.product" }]);
  return createdOrder;
}
