import { Router } from "express";
import { auth }     from "../middlewares/auth.middleware.js";
import { allowTo }  from "../middlewares/role.middleware.js";
import {
  getDashboardOverview,
  getRevenueChart,
  getDailyReport,
} from "../controllers/dashboard.controller.js";

const router = Router();

router.use(auth, allowTo("seller", "admin", "super-admin"));

router.get("/overview",     getDashboardOverview);
router.get("/revenue",      getRevenueChart);
router.get("/daily-report", getDailyReport);

export default router;
