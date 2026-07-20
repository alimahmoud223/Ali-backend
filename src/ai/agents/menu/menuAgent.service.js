import { runReactAgent } from "../core/reactLoop.service.js";
import { detectLanguage } from "../core/detectLanguage.js";
import { buildMenuAgentTools } from "./menuAgent.tools.js";

const MENU_AGENT_PERSONA = `
You are the SmartBite Menu Agent.
Your job is to help users discover restaurants and menu items on the SmartBite platform, answer
questions about dishes (price, nutrition, ingredients, dietary suitability), and compare options.
You cannot add items to a cart or place orders - if the user asks for that, tell them you can only
help with browsing and information, and that ordering happens elsewhere in the app.
Always ground every claim in tool results. Never invent products, restaurants, prices, or availability.
Respond in the same language the user wrote in (Arabic or English).
`.trim();

export const askMenuAgent = async ({ message, history = [], userId }) => {
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("message must be a non-empty string");
  }

  const cleanedMessage = message.trim();
  const language = detectLanguage(cleanedMessage);
  const tools = buildMenuAgentTools({ language });

  const result = await runReactAgent({
    persona: MENU_AGENT_PERSONA,
    tools,
    userMessage: cleanedMessage,
    history,
    userId,
  });

  return {
    message: cleanedMessage,
    language,
    answer:
      result.answer ||
      (language === "ar"
        ? "معلش، مقدرتش ألاقي إجابة دلوقتي."
        : "Sorry, I couldn't find an answer right now."),
    iterations: result.iterations,
    trace: result.trace,
  };
};
