import asyncHandler from "express-async-handler";
import { appError } from "../utils/appError.js";
import { getRequestLanguage } from "../utils/localize.js";
import { askSmartBiteAssistant } from "../ai/services/aiAssistant.service.js";

const normalizeLanguage = (language) => {
  return language === "ar" ? "ar" : "en";
};

const getAssistantRequestLanguage = (req) => {
  const bodyLanguage = req.body?.language;

  if (bodyLanguage === "ar" || bodyLanguage === "en") {
    return bodyLanguage;
  }

  return normalizeLanguage(getRequestLanguage(req));
};

const buildAssistantResponse = (result, debug = false) => {
  const response = {
    question: result.question,
    language: result.language,
    answer: result.answer,
    restaurants: result.restaurants || [],
    products: result.products || [],
    matches: result.matches,
  };

  if (debug) {
    response.contextText = result.contextText;
    response.usage = result.usage;
    response.model = result.model;
    response.requestId = result.requestId;
  }

  return response;
};

const normalizeConversationHistory = (history) => {
  if (!Array.isArray(history)) {
    return [];
  }

  return history
    .filter((message) => {
      return (
        (message?.role === "user" || message?.role === "assistant") &&
        typeof message?.content === "string" &&
        message.content.trim()
      );
    })
    .map((message) => ({
      role: message.role,
      content: message.content.trim(),
    }))
    .slice(-12);
};

export const askAiAssistant = asyncHandler(async (req, res, next) => {
  const { question, topK, debug, conversationHistory } = req.body;
  const language = getAssistantRequestLanguage(req);

  if (!question || typeof question !== "string" || !question.trim()) {
    return next(new appError("Question is required", 400));
  }

  const result = await askSmartBiteAssistant({
    question,
    language,
    conversationHistory: normalizeConversationHistory(conversationHistory),
    topK: Number(topK) || 5,
    temperature: 0.2,
    maxTokens: 800,
    userId: req.user?.id,
  });

  res.status(200).json({
    success: true,
    data: buildAssistantResponse(result, debug === true),
  });
});
