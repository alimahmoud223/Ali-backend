import Cart from "../models/cart.model.js";
import Product from "../models/product.model.js";
import { appError } from "../utils/appError.js";
import { getRequestLanguage, localizeObject, localizedValue } from "../utils/localize.js";
import { calculateOrderTotals } from "../utils/pricing.js";

export async function getOrCreateCart(userId) {
  return Cart.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, items: [] } },
    { returnDocument: "after", upsert: true }
  );
}

export function serializeCart(cart, language) {
  const populatedItems = cart.items.filter((item) => item.product);
  const pricedItems = populatedItems.map((item) => ({
    product: item.product,
    quantity: item.quantity,
    price: item.product.price,
  }));
  const totals = calculateOrderTotals(pricedItems);

  return {
    id: cart._id,
    items: populatedItems.map((item) => ({
      product: localizeObject(item.product, language),
      quantity: item.quantity,
      lineTotal: Number((item.product.price * item.quantity).toFixed(2)),
    })),
    totals,
    totalItems: populatedItems.reduce((sum, item) => sum + item.quantity, 0),
  };
}

// Shared by the HTTP controller and AI tools so cart validation and mutation
// remain in one place.
export async function addProductToCartForUser({ userId, productId }) {
  if (!userId || !productId) {
    throw new appError("userId and productId are required", 400);
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new appError("Product not found", 404);
  }
  if (!product.isAvailable || product.stock === 0) {
    throw new appError("Product is currently unavailable", 400);
  }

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
      throw new appError("Cart items must belong to one restaurant", 400);
    }
  }

  if (!existingItem) {
    cart.items.push({ product: product._id, quantity: 1 });
    await cart.save();
  }

  await cart.populate("items.product");
  return { cart, alreadyInCart: Boolean(existingItem) };
}

export const getMyCart = async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(req.user.id);
    await cart.populate("items.product");

    res.status(200).json({ cart: serializeCart(cart, getRequestLanguage(req)) });
  } catch (err) {
    next(err);
  }
};

export const addCartItem = async (req, res, next) => {
  try {
    const { productId } = req.body;

    if (!productId) {
      return next(new appError(req.t("cart.productRequired"), 400));
    }

    const { cart, alreadyInCart } = await addProductToCartForUser({
      userId: req.user.id,
      productId,
    });

    res.status(200).json({
      message: req.t(alreadyInCart ? "cart.alreadyExists" : "cart.added"),
      cart: serializeCart(cart, getRequestLanguage(req)),
    });
  } catch (err) {
    next(err);
  }
};

export const updateCartItem = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const { quantity } = req.body;
    const nextQuantity = Number(quantity);

    if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
      return next(new appError(req.t("cart.invalidQuantity"), 400));
    }

    const cart = await getOrCreateCart(req.user.id);
    const item = cart.items.find((entry) => entry.product.toString() === productId);

    if (!item) {
      return next(new appError(req.t("cart.itemNotFound"), 404));
    }

    const product = await Product.findById(productId);

    if (!product) {
      return next(new appError(req.t("product.notFound"), 404));
    }

    if (product.stock < nextQuantity) {
      return next(new appError(req.t("product.onlyStockAvailable", { stock: product.stock }), 400));
    }

    item.quantity = nextQuantity;
    await cart.save();
    await cart.populate("items.product");

    res.status(200).json({ cart: serializeCart(cart, getRequestLanguage(req)) });
  } catch (err) {
    next(err);
  }
};

export const removeCartItem = async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(req.user.id);
    cart.items = cart.items.filter(
      (item) => item.product.toString() !== req.params.productId
    );
    await cart.save();
    await cart.populate("items.product");

    res.status(200).json({ cart: serializeCart(cart, getRequestLanguage(req)) });
  } catch (err) {
    next(err);
  }
};

export const clearCart = async (req, res, next) => {
  try {
    const cart = await getOrCreateCart(req.user.id);
    cart.items = [];
    await cart.save();

    res.status(200).json({ cart: serializeCart(cart, getRequestLanguage(req)) });
  } catch (err) {
    next(err);
  }
};
