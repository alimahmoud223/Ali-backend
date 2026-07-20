import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";

import {
  getMyOrders,
  getOrderById,
  getAllOrders,
  cancelOrder,
  updateOrderStatus,
  createOrder,
  confirmCartOrder,
  updateFulfilmentStatus,
} from "../controllers/order.controller.js";

const router = Router();

router.use(auth);

/* ── Customer ── */
router.get("/my", getMyOrders);
router.post("/", createOrder);
router.post("/confirm-cart", confirmCartOrder);
router.patch("/:id/cancel", cancelOrder);

/* ── Shared (role-aware inside controller) ── */
// Customer sees their own order; seller sees any order in their
// restaurant; admin sees any order.
router.get("/:id", getOrderById);

/* ── Seller / Restaurant owner — fulfilment only ── */
// Powers Accept / Reject / Preparing / On Delivery / Delivered on
// the dashboard. Seller can ONLY change orderStatus — not payment status.
// "admin" و "super-admin" متضافين كمان عشان لو صاحب المطعم شغال
// بحساب admin role بدل seller (زي ما موضح في restaurant.controller.js validOwnerRoles).
router.patch(
  "/:id/fulfil",
  allowTo("seller", "admin", "super-admin"),
  updateFulfilmentStatus,
);

/* ── Admin ── */
router.get("/", allowTo("admin", "super-admin"), getAllOrders);
router.patch("/:id/status", allowTo("super-admin"), updateOrderStatus);

export default router;
