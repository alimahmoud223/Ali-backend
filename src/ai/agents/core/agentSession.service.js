import AgentSession from "../../../models/agentSession.model.js";

const SESSION_TTL_MINUTES = 30;
// Keep only the most recent N messages (user+assistant combined) in a session
// so long conversations don't grow the prompt (and the Mongo doc) forever.
const MAX_STORED_MESSAGES = 20;

const buildExpiry = () => new Date(Date.now() + SESSION_TTL_MINUTES * 60 * 1000);

/**
 * Finds an existing session owned by this user for this agent type, or
 * creates a new one. If sessionId is missing, not found, expired, or owned
 * by a different user, a brand new session is created instead of throwing -
 * the caller always gets back a usable session.
 */
export const getOrCreateSession = async ({ sessionId, userId, agentType }) => {
  if (sessionId) {
    const existing = await AgentSession.findById(sessionId);

    if (
      existing &&
      existing.agentType === agentType &&
      existing.user.toString() === userId.toString()
    ) {
      return existing;
    }
  }

  return AgentSession.create({
    user: userId,
    agentType,
    messages: [],
    expiresAt: buildExpiry(),
  });
};

export const toHistoryMessages = (session) => {
  return session.messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
};

export const appendTurn = async (session, { userMessage, assistantMessage }) => {
  session.messages.push({ role: "user", content: userMessage });
  session.messages.push({ role: "assistant", content: assistantMessage });

  if (session.messages.length > MAX_STORED_MESSAGES) {
    session.messages = session.messages.slice(-MAX_STORED_MESSAGES);
  }

  session.expiresAt = buildExpiry();
  await session.save();
};
