import { Router } from "express";

import {
  paymobWebhook
} from "../controllers/webhook.controller.js";

const router = Router();

router.post(
  "/paymob",
  paymobWebhook
);

export default router;