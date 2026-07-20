import asyncHandler from "express-async-handler";
import { appError } from "../utils/appError.js";
import { askMenuAgent } from "../ai/agents/menu/menuAgent.service.js";

export const chatWithMenuAgent = asyncHandler(async (req, res, next) => {
  const { message, debug } = req.body;

  if (!message || typeof message !== "string" || !message.trim()) {
    return next(new appError("message is required", 400));
  }

  const result = await askMenuAgent({ message, userId: req.user?.id });

  const response = {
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
