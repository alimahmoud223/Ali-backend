import Cart from "../../../models/cart.model.js";
import Product from "../../../models/product.model.js";
import Order from "../../../models/order.model.js";
import { localizedValue } from "../../../utils/localize.js";
import { calculateOrderTotals } from "../../../utils/pricing.js";
import { ORDER_STATUS } from "../../../utils/orderStatus.js";
import { createOrderNotification } from "../../../controllers/notification.controller.js";
import { createCashOrder, prepareOrderCheckout } from "../../../services/orderCheckout.service.js";
import { buildMenuAgentTools } from "../menu/menuAgent.tools.js";

const CONFIRMATION_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I to avoid confusion
const PENDING_ORDER_TTL_MS = 5 * 60 * 1000; // confirmation code is valid for 5 minutes

const generateConfirmationCode = () => {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code +=
      CONFIRMATION_CODE_ALPHABET[
        Math.floor(Math.random() * CONFIRMATION_CODE_ALPHABET.length)
      ];
  }
  return code;
};

const getOrCreateCart = async (userId) => {
  return Cart.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, items: [] } },
    { returnDocument: "after", upsert: true },
  );
};

const summarizeCart = (cart, language) => {
  const populatedItems = cart.items.filter((item) => item.product);
  const pricedItems = populatedItems.map((item) => ({
    price: item.product.price,
    quantity: item.quantity,
  }));
  const totals = calculateOrderTotals(pricedItems);

  return {
    items: populatedItems.map((item) => ({
      productId: item.product._id.toString(),
      name: localizedValue(item.product.name, language),
      quantity: item.quantity,
      unitPrice: item.product.price,
      lineTotal: Number((item.product.price * item.quantity).toFixed(2)),
    })),
    totals,
    isEmpty: populatedItems.length === 0,
  };
};

/**
 * Builds the Order Agent's tool set for a single request, scoped to one
 * userId so the agent can never read or mutate another user's cart/orders.
 * Reuses the Menu Agent's read-only search tools so users can find products
 * without leaving the ordering conversation.
 */
export const buildOrderAgentTools = ({ language = "en", userId, session }) => {
  const searchTools = buildMenuAgentTools({ language }).filter((tool) =>
    ["search_products", "get_product_details"].includes(tool.name),
  );

  const cartAndOrderTools = [
    {
      name: "get_cart_summary",
      description:
        "Get the current cart contents and price totals (subtotal, delivery fee, tax, total). Always call this before starting checkout so the user can see the exact amount.",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        const cart = await getOrCreateCart(userId);
        await cart.populate("items.product");
        return summarizeCart(cart, language);
      },
    },
    {
      name: "add_to_cart",
      description:
        "Add a product to the user's cart, or increase its quantity if it's already there.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: {
            type: "number",
            description: "how many to add, default 1",
          },
        },
        required: ["productId"],
      },
      execute: async (args) => {
        const product = await Product.findById(args.productId);

        if (!product) return { error: "Product not found" };
        if (!product.isAvailable || product.stock === 0) {
          return {
            error: `${localizedValue(product.name, language)} is currently unavailable`,
          };
        }

        const addQuantity = Math.max(1, Number(args.quantity) || 1);
        const cart = await getOrCreateCart(userId);
        const existingItem = cart.items.find(
          (item) => item.product.toString() === product._id.toString(),
        );

        if (!existingItem && cart.items.length > 0) {
          const currentProduct = await Product.findById(cart.items[0].product).select("restaurant");
          if (
            currentProduct?.restaurant &&
            product.restaurant &&
            currentProduct.restaurant.toString() !== product.restaurant.toString()
          ) {
            return { error: "Cart items must belong to one restaurant" };
          }
        }

        const nextQuantity = Math.min(
          (existingItem?.quantity || 0) + addQuantity,
          product.stock,
        );

        if (nextQuantity === 0) {
          return { error: "Out of stock" };
        }

        if (existingItem) {
          existingItem.quantity = nextQuantity;
        } else {
          cart.items.push({ product: product._id, quantity: nextQuantity });
        }

        await cart.save();
        await cart.populate("items.product");
        return summarizeCart(cart, language);
      },
    },
    {
      name: "update_cart_item",
      description:
        "Set the exact quantity of a product already in the cart. Use remove_cart_item instead if the quantity should become 0.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "number" },
        },
        required: ["productId", "quantity"],
      },
      execute: async (args) => {
        const nextQuantity = Number(args.quantity);

        if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
          return { error: "quantity must be a positive integer" };
        }

        const product = await Product.findById(args.productId);
        if (!product) return { error: "Product not found" };
        if (product.stock < nextQuantity) {
          return { error: `Only ${product.stock} left in stock` };
        }

        const cart = await getOrCreateCart(userId);
        const item = cart.items.find(
          (entry) => entry.product.toString() === args.productId,
        );
        if (!item) return { error: "Item not in cart" };

        item.quantity = nextQuantity;
        await cart.save();
        await cart.populate("items.product");
        return summarizeCart(cart, language);
      },
    },
    {
      name: "remove_cart_item",
      description: "Remove a product from the cart entirely.",
      parameters: {
        type: "object",
        properties: { productId: { type: "string" } },
        required: ["productId"],
      },
      execute: async (args) => {
        const cart = await getOrCreateCart(userId);
        cart.items = cart.items.filter(
          (item) => item.product.toString() !== args.productId,
        );
        await cart.save();
        await cart.populate("items.product");
        return summarizeCart(cart, language);
      },
    },
    {
      name: "clear_cart",
      description: "Remove all items from the cart.",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        const cart = await getOrCreateCart(userId);
        cart.items = [];
        await cart.save();
        return { items: [], totals: calculateOrderTotals([]), isEmpty: true };
      },
    },
    {
      name: "get_order_status",
      description:
        "Get the status of one of the user's own past orders. If orderNumber is omitted, returns their most recent order.",
      parameters: {
        type: "object",
        properties: {
          orderNumber: {
            type: "number",
            description: "optional order number to look up",
          },
        },
      },
      execute: async (args) => {
        const filter = { user: userId };

        if (typeof args.orderNumber === "number") {
          filter.orderNumber = args.orderNumber;
        }

        const order = await Order.findOne(filter).sort({ createdAt: -1 });

        if (!order) {
          return { error: "No matching order found" };
        }

        return {
          orderNumber: order.orderNumber,
          status: order.orderStatus,
          totalAmount: order.totalAmount,
          createdAt: order.createdAt,
          items: order.items.map((item) => ({
            name: localizedValue(item.name, language),
            quantity: item.quantity,
            price: item.price,
          })),
        };
      },
    },
    {
      name: "prepare_order",
      description:
        "Compute the final order total and issue a confirmation code. This does NOT create the order yet. Call it once, after showing get_cart_summary, when the user is ready to check out. Then tell the user the exact total and ask them to repeat the confirmation code back to you before calling confirm_order.",
      parameters: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerPhone: { type: "string" },
          address: { type: "string" },
          notes: { type: "string" },
        },
        required: ["customerName", "customerPhone", "address"],
      },
      execute: async (args) => {
        if (
          !args.customerName?.trim() ||
          !args.customerPhone?.trim() ||
          !args.address?.trim()
        ) {
          return {
            error: "customerName, customerPhone, and address are all required",
          };
        }

        const cart = await getOrCreateCart(userId);
        await cart.populate("items.product");

        if (cart.items.length === 0) {
          return { error: "Cart is empty, nothing to order" };
        }

        const prepared = await prepareOrderCheckout({
          rawItems: cart.items.map((item) => ({
            product: item.product._id,
            quantity: item.quantity,
          })),
          paymentMethod: "cash",
        });

        const totals = prepared.totals;
        const confirmationCode = generateConfirmationCode();

        session.pendingOrder = {
          confirmationCode,
          customerName: args.customerName.trim(),
          customerPhone: args.customerPhone.trim(),
          address: args.address.trim(),
          notes: args.notes?.trim() || "",
          totalAmount: totals.total,
          expiresAt: new Date(Date.now() + PENDING_ORDER_TTL_MS),
        };
        await session.save();

        return {
          confirmationCode,
          totals,
          instructionsForModel:
            "Tell the user this exact code and the total, and ask them to say the code back to confirm. Do not call confirm_order until they do.",
        };
      },
    },
    {
      name: "confirm_order",
      description:
        "Actually create the order. Only call this after the user has replied with the exact confirmation code that prepare_order gave them - never guess or invent a code.",
      parameters: {
        type: "object",
        properties: {
          confirmationCode: {
            type: "string",
            description: "the code the user just repeated back",
          },
        },
        required: ["confirmationCode"],
      },
      execute: async (args) => {
        const pending = session.pendingOrder;

        if (!pending) {
          return {
            error: "No pending order to confirm. Call prepare_order first.",
          };
        }

        if (pending.expiresAt < new Date()) {
          session.pendingOrder = undefined;
          await session.save();
          return {
            error:
              "The confirmation code expired. Call prepare_order again to get a new one.",
          };
        }

        const submittedCode = (args.confirmationCode || "")
          .trim()
          .toUpperCase();

        if (submittedCode !== pending.confirmationCode) {
          return {
            error:
              "Confirmation code does not match. Ask the user to repeat the exact code, or call prepare_order again.",
          };
        }

        // Re-check stock/availability fresh - it may have changed since prepare_order.
        const cart = await getOrCreateCart(userId);
        await cart.populate("items.product");

        if (cart.items.length === 0) {
          session.pendingOrder = undefined;
          await session.save();
          return { error: "Cart is now empty, nothing to order" };
        }

        const order = await createCashOrder({
          userId,
          customerName: pending.customerName,
          customerPhone: pending.customerPhone,
          address: pending.address,
          rawItems: cart.items.map((item) => ({
            product: item.product._id,
            quantity: item.quantity,
          })),
          notes: pending.notes,
          clearCart: true,
        });

        await createOrderNotification({
          user: userId,
          order: order._id,
          status: ORDER_STATUS.CONFIRMED,
        });

        session.pendingOrder = undefined;
        await session.save();

        return {
          orderId: order._id.toString(),
          orderNumber: order.orderNumber,
          totalAmount: order.totalAmount,
          status: order.orderStatus,
        };
      },
    },
  ];

  return [...searchTools, ...cartAndOrderTools];
};
