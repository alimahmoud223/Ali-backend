import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { chatWithOrderAgent } from "../controllers/orderAgent.controller.js";

const router = Router();

router.post("/chat", auth, chatWithOrderAgent);

export default router;
