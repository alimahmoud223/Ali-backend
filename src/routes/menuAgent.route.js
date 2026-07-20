import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { chatWithMenuAgent } from "../controllers/menuAgent.controller.js";

const router = Router();

router.post("/chat", auth, chatWithMenuAgent);

export default router;
