import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import {
  getRestaurantsStats,
  getRestaurantStats,
  suspendRestaurant,
  unsuspendRestaurant,
  extendSubscription,
  updateCommission,
  getDashboardStats,
  getUsers,
  updateUserRole,
  getUser,
  updateUserStatus,
  deleteUser,
  getOrders,
  getOrder,
  updateOrderStatus,
  getProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  getOrderLimitRequests,
  reviewOrderLimitRequest,
} from "../controllers/admin.controller.js";

const router = Router();

// Everything here is platform-wide (crosses every restaurant), so it
// stays super-admin only — "admin" is the restaurant-owner role (see
// restaurant.controller.js validOwnerRoles) and must not get visibility
// into other restaurants' users/orders/products through this panel.
router.use(auth, allowTo("super-admin"));

router.get("/stats", getDashboardStats);

router.get("/restaurants", getRestaurantsStats);
router.get("/restaurants/:id/stats", getRestaurantStats);
router.patch("/restaurants/:id/suspend", suspendRestaurant);
router.patch("/restaurants/:id/unsuspend", unsuspendRestaurant);
router.patch("/restaurants/:id/subscription", extendSubscription);
router.patch("/restaurants/:id/commission", updateCommission);

router.get("/users", getUsers);
router.patch("/users/:id/role", updateUserRole);
router.get("/users/:id", getUser);
router.patch("/users/:id/status", updateUserStatus);
router.delete("/users/:id", deleteUser);

router.get("/orders", getOrders);
router.get("/orders/:id", getOrder);
router.patch("/orders/:id/status", updateOrderStatus);

router.get("/products", getProducts);
router.get("/products/:id", getProduct);
router.patch("/products/:id", updateProduct);
router.delete("/products/:id", deleteProduct);

router.get("/order-limit-requests", getOrderLimitRequests);
router.patch("/order-limit-requests/:id/review", reviewOrderLimitRequest);

export default router;
