import { Router } from "express";
import { createPayment, getPaymentStatus } from "../controllers/payment.controller.js";
import { auth } from "../middlewares/auth.middleware.js";

const router = Router();

router.use(auth);
router.post("/pay",            createPayment);
router.get("/status/:orderId", getPaymentStatus);

export default router;