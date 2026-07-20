import asyncHandler from "express-async-handler";
import { appError } from "../utils/appError.js";
import { askOrderAgent } from "../ai/agents/order/orderAgent.service.js";

export const chatWithOrderAgent = asyncHandler(async (req, res, next) => {
  const { message, sessionId, debug } = req.body;

  if (!message || typeof message !== "string" || !message.trim()) {
    return next(new appError("message is required", 400));
  }

  const result = await askOrderAgent({
    message,
    userId: req.user.id,
    sessionId: sessionId || null,
  });

  const response = {
    sessionId: result.sessionId,
    answer: result.answer,
    language: result.language,
  };

  if (debug === true) {
    response.iterations = result.iterations;
    response.trace = result.trace;
  }

  res.status(200).json({
    success: true,
    data: response,
  });
});
