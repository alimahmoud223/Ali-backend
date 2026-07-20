import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import {
  addCartItem,
  clearCart,
  getMyCart,
  removeCartItem,
  updateCartItem,
} from "../controllers/cart.controller.js";

const router = Router();

router.use(auth);

router.get("/", getMyCart);
router.post("/items", addCartItem);
router.patch("/items/:productId", updateCartItem);
router.delete("/items/:productId", removeCartItem);
router.delete("/", clearCart);

export default router;
