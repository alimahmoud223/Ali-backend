import { Router } from "express";
import { auth } from "../middlewares/auth.middleware.js";
import { askAiAssistant } from "../controllers/aiAssistant.controller.js";

const router = Router();

router.post("/chat", auth, askAiAssistant);

export default router;
