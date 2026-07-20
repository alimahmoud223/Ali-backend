import { createChatCompletion } from "../../providers/itiProvider.service.js";

const DEFAULT_MAX_ITERATIONS = 6;

const stripCodeFences = (text) => {
  return text.replace(/```json/gi, "").replace(/```/g, "").trim();
};

/**
 * ITI's model has no native tool-use / function-calling API, so we ask the
 * model to reply with a raw JSON object and parse it ourselves. This finds
 * the first balanced {...} block in the text, ignoring any stray commentary
 * or markdown fences the model adds around it.
 */
const extractJsonObject = (text) => {
  const cleaned = stripCodeFences(text);
  const start = cleaned.indexOf("{");

  if (start === -1) {
    throw new Error("No JSON object found in model response");
  }

  let depth = 0;

  for (let i = start; i < cleaned.length; i += 1) {
    if (cleaned[i] === "{") depth += 1;
    if (cleaned[i] === "}") depth -= 1;

    if (depth === 0) {
      const jsonSlice = cleaned.slice(start, i + 1);
      return JSON.parse(jsonSlice);
    }
  }

  throw new Error("Unbalanced JSON object in model response");
};

const validateStep = (step) => {
  if (typeof step !== "object" || step === null) {
    throw new Error("Model step must be a JSON object");
  }

  const hasAction = step.action && typeof step.action === "object";
  const hasFinalAnswer =
    typeof step.final_answer === "string" && step.final_answer.trim().length > 0;

  if (hasAction === hasFinalAnswer) {
    throw new Error(
      'Response must contain exactly one of "action" or "final_answer", not both or neither'
    );
  }

  if (hasAction && typeof step.action.tool !== "string") {
    throw new Error('"action.tool" must be a string');
  }

  return step;
};

const formatToolsForPrompt = (tools) => {
  return tools
    .map((tool) => {
      return `- ${tool.name}: ${tool.description}\n  parameters (JSON schema): ${JSON.stringify(
        tool.parameters
      )}`;
    })
    .join("\n");
};

const buildSystemPrompt = ({ persona, tools }) => {
  return `
${persona}

You can call the following tools to gather real SmartBite data before answering.
Never invent products, restaurants, prices, or availability - only use what the tools return.

Available tools:
${formatToolsForPrompt(tools)}

You MUST reply with a single raw JSON object and nothing else - no markdown fences, no prose before or after it.

While you still need more information, reply:
{"thought": "short reason for this step", "action": {"tool": "<tool_name>", "args": { }}, "final_answer": null}

Once you have enough information to answer, reply:
{"thought": "short reason you are ready", "action": null, "final_answer": "<answer text, in the user's language>"}

Rules:
- Exactly one of "action" or "final_answer" must be non-null, never both, never neither.
- Only call tools from the list above, using the exact argument names shown.
- If a tool returns an error or an empty result, change your next action instead of repeating the same call.
- Keep "thought" to one short sentence.
- Never wrap the JSON in markdown code fences or add any text outside the JSON object.
`.trim();
};

const runTool = async (tools, action, userId) => {
  const tool = tools.find((candidate) => candidate.name === action.tool);

  if (!tool) {
    const error = new Error(
      `Unknown tool "${action.tool}". Available tools: ${tools
        .map((candidate) => candidate.name)
        .join(", ")}`,
    );
    console.error("Agent tool lookup failed", {
      toolName: action.tool,
      arguments: action.args || {},
      userId: userId || null,
      stack: error.stack,
    });
    throw error;
  }

  const toolContext = {
    toolName: tool.name,
    arguments: action.args || {},
    userId: userId || null,
  };
  console.info("Agent tool execution started", toolContext);

  try {
    const result = await tool.execute(action.args || {});
    console.info("Agent tool execution completed", {
      ...toolContext,
      result,
    });
    return { result };
  } catch (error) {
    console.error("Agent tool execution failed", {
      ...toolContext,
      error: {
        name: error?.name,
        message: error?.message,
        stack: error?.stack,
      },
    });
    throw error;
  }
};

/**
 * Runs a single-agent ReAct loop against the ITI chat model.
 *
 * @param {string} persona - system-level description of the agent's role
 * @param {Array} tools - [{ name, description, parameters, execute(args) }]
 * @param {string} userMessage - the current user turn
 * @param {Array} history - prior { role, content } messages (empty for stateless calls)
 * @param {string} userId - authenticated user executing tools (for audit logs)
 * @param {number} maxIterations - safety cap on tool-call loops
 */
export const runReactAgent = async ({
  persona,
  tools,
  userMessage,
  history = [],
  userId,
  maxIterations = DEFAULT_MAX_ITERATIONS,
  temperature = 0.1,
}) => {
  const systemPrompt = buildSystemPrompt({ persona, tools });

  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage },
  ];

  const trace = [];

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const chat = await createChatCompletion({
      messages,
      temperature,
      maxTokens: 800,
    });

    let step;

    try {
      step = validateStep(extractJsonObject(chat.text));
    } catch (parseError) {
      messages.push({ role: "assistant", content: chat.text });
      messages.push({
        role: "user",
        content: `Your last response was invalid: ${parseError.message}. Reply again with ONLY the required JSON object.`,
      });
      trace.push({ iteration, error: parseError.message, raw: chat.text });
      continue;
    }

    messages.push({ role: "assistant", content: chat.text });

    if (step.final_answer) {
      trace.push({ iteration, thought: step.thought, final_answer: step.final_answer });

      return {
        answer: step.final_answer,
        iterations: iteration + 1,
        messages,
        trace,
      };
    }

    const observation = await runTool(tools, step.action, userId);
    trace.push({ iteration, thought: step.thought, action: step.action, observation });

    messages.push({
      role: "user",
      content: `Observation: ${JSON.stringify(observation)}`,
    });
  }

  return {
    answer: null,
    iterations: maxIterations,
    messages,
    trace,
    error: "Max iterations reached without a final answer",
  };
};
