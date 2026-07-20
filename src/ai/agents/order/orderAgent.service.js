import { runReactAgent } from "../core/reactLoop.service.js";
import { detectLanguage } from "../core/detectLanguage.js";
import { buildOrderAgentTools } from "./orderAgent.tools.js";
import {
  getOrCreateSession,
  toHistoryMessages,
  appendTurn,
} from "../core/agentSession.service.js";

const ORDER_AGENT_PERSONA = `
You are the SmartBite Order Agent.
Your job is to help a user build an order: find products, manage their cart, and place a real order.

Checkout flow (must follow exactly):
1. Show the cart total with get_cart_summary before checkout.
2. Once the user wants to check out and you have their customerName, customerPhone, and address,
   call prepare_order. This returns a confirmation code - it does NOT place the order yet.
3. Tell the user the total and the exact confirmation code, and ask them to repeat the code back.
4. Only when the user's next message contains that exact code, call confirm_order with it.
5. Never call confirm_order with a code you made up yourself - only use a code the user actually typed.

Other rules:
- If customerName, customerPhone, or address are missing, ask for them before calling prepare_order.
- Never invent products, prices, stock, or availability - only use what tools return.
Respond in the same language the user wrote in (Arabic or English).
`.trim();

export const askOrderAgent = async ({ message, userId, sessionId }) => {
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("message must be a non-empty string");
  }
  if (!userId) {
    throw new Error("userId is required");
  }

  const cleanedMessage = message.trim();
  const language = detectLanguage(cleanedMessage);

  const session = await getOrCreateSession({ sessionId, userId, agentType: "order" });
  const history = toHistoryMessages(session);
  const tools = buildOrderAgentTools({ language, userId, session });

  const result = await runReactAgent({
    persona: ORDER_AGENT_PERSONA,
    tools,
    userMessage: cleanedMessage,
    history,
    userId,
  });

  const answer =
    result.answer ||
    (language === "ar"
      ? "معلش، مقدرتش أكمل الطلب دلوقتي. جرب تاني أو كلم الدعم."
      : "Sorry, I couldn't complete that just now. Please try again or contact support.");

  await appendTurn(session, { userMessage: cleanedMessage, assistantMessage: answer });

  return {
    sessionId: session._id.toString(),
    message: cleanedMessage,
    language,
    answer,
    iterations: result.iterations,
    trace: result.trace,
  };
};
