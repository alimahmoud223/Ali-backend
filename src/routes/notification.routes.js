import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import {
  getNotificationsSummary,
  markOrderSeen,
  markAllOrdersSeen,
} from "../controllers/notification.controller.js";

const router = Router();

// Dashboard notifications belong to whoever owns the restaurant —
// "seller" is the normal owner role, "admin" covers accounts created
// with elevated access (see restaurant.controller.js validOwnerRoles).
// Not super-admin (platform-wide), not a plain customer.
router.use(auth, allowTo("seller", "admin"));

router.get("/summary", getNotificationsSummary);
router.patch("/orders/:id/seen", markOrderSeen);
router.patch("/orders/seen-all", markAllOrdersSeen);

export default router;
