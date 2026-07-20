import { runReactAgent } from "../agents/core/reactLoop.service.js";
import { retrieveRelevantAiContext } from "../retrieval/ragRetrieval.service.js";
import Product from "../../models/product.model.js";
import Cart from "../../models/cart.model.js";
import { calculateOrderTotals } from "../../utils/pricing.js";
import {
  addProductToCartForUser,
  serializeCart,
} from "../../controllers/cart.controller.js";
import { localizedValue, localizedSearchFilter } from "../../utils/localize.js";

const validateQuestion = (question) => {
  if (typeof question !== "string" || !question.trim()) {
    throw new Error("question must be a non-empty string");
  }

  return question.trim();
};

const normalizeLanguage = (language) => {
  return language === "ar" ? "ar" : "en";
};

const getResponseLanguageName = (language) => {
  return normalizeLanguage(language) === "ar" ? "Arabic" : "English";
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

const formatConversationHistory = (history) => {
  const normalizedHistory = normalizeConversationHistory(history);

  if (normalizedHistory.length === 0) {
    return "No prior conversation history was provided.";
  }

  return normalizedHistory
    .map((message) => {
      const label = message.role === "assistant" ? "Assistant" : "User";
      return `${label}: ${message.content}`;
    })
    .join("\n");
};

const getStructuredResults = (matches = []) => {
  const restaurants = [];
  const products = [];
  const seenRestaurants = new Set();
  const seenProducts = new Set();

  matches.forEach((match) => {
    if (!match?.data?._id) {
      return;
    }

    if (match.sourceType === "restaurant" && !seenRestaurants.has(match.data._id)) {
      seenRestaurants.add(match.data._id);
      restaurants.push(match.data);
    }

    if (match.sourceType === "product" && !seenProducts.has(match.data._id)) {
      seenProducts.add(match.data._id);
      products.push(match.data);
    }
  });

  return {
    restaurants,
    products,
  };
};

const toFiniteNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const addNutritionFilter = (filter, field, minimum, maximum) => {
  const min = toFiniteNumber(minimum);
  const max = toFiniteNumber(maximum);

  if (min === null && max === null) {
    return false;
  }

  // $type prevents legacy/malformed values from being treated as nutrition
  // data. Products without a usable value are simply not returned.
  filter[field] = { $type: "number" };
  if (min !== null) filter[field].$gte = min;
  if (max !== null) filter[field].$lte = max;
  return true;
};

const toAssistantProductCard = (product, language) => ({
  _id: product._id.toString(),
  name: localizedValue(product.name, language),
  description: localizedValue(product.description, language),
  category: localizedValue(product.category, language),
  image: product.image || null,
  price: product.price,
  isAvailable: Boolean(product.isAvailable),
  stock: Number(product.stock || 0),
  // Product.Protein intentionally uses the production schema's capital P.
  calories: toFiniteNumber(product.calories),
  Protein: toFiniteNumber(product.Protein),
  carbs: toFiniteNumber(product.carbs),
  fat: toFiniteNumber(product.fat),
});

const buildSystemPrompt = () => {
  return `
You are SmartBite AI Assistant.

Your job is to help users choose restaurants and food items from SmartBite.

Use the provided SmartBite context as your main source of truth.

Rules:
- Recommend only items that appear in the provided context.
- Mention product names, restaurant names, prices, calories, protein, and dietary flags when useful.
- For nutrition requests, reason about the requested nutrient and call search_products with its nutrition filters before answering. Use an empty query unless the user also requested a dish keyword. The production product field is Protein (capital P), not protein.
- If the context does not contain enough information, say that you do not have enough data from SmartBite.
- Do not invent products, restaurants, prices, nutrition values, offers, or availability.
- Keep the answer clear and helpful.
- Follow the requested response language exactly.
`.trim();
};

const buildUserPrompt = ({
  question,
  contextText,
  conversationHistory,
  responseLanguage,
}) => {
  return `
User question:
${question}

Response language:
${responseLanguage}

Important language rule:
Answer only in ${responseLanguage}.
Do not switch to another language.
The user question may be written in a different language; understand it, but do not copy its language unless it matches ${responseLanguage}.
If the response language is English, write the full answer in English.
If the response language is Arabic, write the full answer in Arabic.

SmartBite context:
${contextText || "No relevant SmartBite context was found."}

Conversation history:
${formatConversationHistory(conversationHistory)}

Answer the user based only on the SmartBite context above.
Use conversation history only to understand follow-up references and user preferences.
`.trim();
};

const buildAssistantTools = ({ question, language, conversationHistory, userId }) => {
  const historySummary = normalizeConversationHistory(conversationHistory).slice(-6);
  const rememberedProducts = historySummary
    .flatMap((message) => {
      if (!message.content) return [];
      const match = message.content.match(/productId:([^\s,;]+)/gi) || [];
      return match.map((token) => token.replace(/productId:/i, ""));
    })
    .filter(Boolean);

  return [
    {
      name: "retrieve_context",
      description:
        "Retrieve SmartBite knowledge for the current user question using the existing RAG retrieval pipeline.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          language: { type: "string" },
          topK: { type: "number" },
        },
        required: ["query"],
      },
      execute: async (args) => {
        const retrieval = await retrieveRelevantAiContext({
          query: args.query || question,
          language: args.language || language,
          topK: args.topK || 5,
        });

        return retrieval;
      },
    },
    {
      name: "search_products",
      description:
        "Search available products from MongoDB. For nutrition requests, use nutrition filters (for example minProtein: 20, maxCalories: 500, minCarbs, or maxFat) before answering. Products missing the requested nutrition value are excluded.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          topK: { type: "number" },
          minCalories: { type: "number" },
          maxCalories: { type: "number" },
          minProtein: { type: "number", description: "minimum grams of Product.Protein" },
          maxProtein: { type: "number", description: "maximum grams of Product.Protein" },
          minCarbs: { type: "number" },
          maxCarbs: { type: "number" },
          minFat: { type: "number" },
          maxFat: { type: "number" },
        },
        required: ["query"],
      },
      execute: async (args) => {
        // An explicit empty query is meaningful for nutrition-only requests:
        // it must not fall back to the natural-language question and turn the
        // nutrition filter into an unrelated text search.
        const query = typeof args.query === "string" ? args.query.trim() : question;

        const filter = {
          isAvailable: true,
        };

        if (query) {
          filter.$or = [
            ...localizedSearchFilter("name", query).$or,
            ...localizedSearchFilter("description", query).$or,
            ...localizedSearchFilter("ingredients", query).$or,
          ];
        }

        const hasNutritionFilter = [
          addNutritionFilter(filter, "calories", args.minCalories, args.maxCalories),
          addNutritionFilter(filter, "Protein", args.minProtein, args.maxProtein),
          addNutritionFilter(filter, "carbs", args.minCarbs, args.maxCarbs),
          addNutritionFilter(filter, "fat", args.minFat, args.maxFat),
        ].some(Boolean);

        const products = await Product.find(filter)
          .populate("restaurant")
          .limit(args.topK || 8);

        if (hasNutritionFilter && products.length === 0) {
          console.warn("AI Assistant nutrition search returned no products", {
            minCalories: toFiniteNumber(args.minCalories),
            maxCalories: toFiniteNumber(args.maxCalories),
            minProtein: toFiniteNumber(args.minProtein),
            maxProtein: toFiniteNumber(args.maxProtein),
            minCarbs: toFiniteNumber(args.minCarbs),
            maxCarbs: toFiniteNumber(args.maxCarbs),
            minFat: toFiniteNumber(args.minFat),
            maxFat: toFiniteNumber(args.maxFat),
          });
        }

        return {
          items: products.map((product) => ({
            id: product._id.toString(),
            name: localizedValue(product.name, language),
            price: product.price,
            restaurantId: product.restaurant?._id?.toString?.() || null,
            restaurantName: product.restaurant ? localizedValue(product.restaurant.name, language) : null,
            calories: product.calories ?? null,
            Protein: product.Protein ?? null,
            carbs: product.carbs ?? null,
            fat: product.fat ?? null,
            vegan: Boolean(product.vegan),
            glutenFree: Boolean(product.glutenFree),
          })),
          products: products.map((product) => toAssistantProductCard(product, language)),
        };
      },
    },
    {
      name: "remember_products",
      description:
        "Store the latest product ids returned to the conversation so later follow-up actions can refer to them.",
      parameters: {
        type: "object",
        properties: {
          productIds: { type: "array", items: { type: "string" } },
        },
        required: ["productIds"],
      },
      execute: async (args) => ({
        rememberedProductIds: Array.isArray(args.productIds) ? args.productIds : [],
      }),
    },
    {
      name: "add_to_cart",
      description:
        "Add a product to the authenticated user's cart using the existing cart flow. For references such as 'them' or 'the second one', use productIds returned by search_products or remembered from conversation history.",
      parameters: {
        type: "object",
        properties: {
          productIds: { type: "array", items: { type: "string" } },
        },
      },
      execute: async (args) => {
        if (!userId) return { error: "userId is required" };

        const productIds = (args.productIds || rememberedProducts).filter(Boolean);
        if (productIds.length === 0) {
          return { error: "No products selected or remembered" };
        }

        let latestCart = null;
        for (const productId of productIds) {
          const addition = await addProductToCartForUser({ userId, productId });
          latestCart = addition.cart;
        }

        return {
          addedProductIds: productIds,
          cart: latestCart ? serializeCart(latestCart, language) : null,
        };
      },
    },
    {
      name: "get_cart_summary",
      description: "Read the current cart and return the summary for the authenticated user.",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        if (!userId) return { error: "userId is required" };

        const cart = await Cart.findOne({ user: userId }).populate("items.product");
        if (!cart || cart.items.length === 0) return { items: [], total: 0 };

        const items = cart.items.map((item) => ({
          productId: item.product._id.toString(),
          name: localizedValue(item.product.name, language),
          quantity: item.quantity,
          price: item.product.price,
        }));
        const totals = calculateOrderTotals(items);
        return { items, total: totals.total };
      },
    },
  ];
};

export const collectAgentArtifacts = ({ trace = [] }) => {
  const retrievalStep = trace.find((entry) => entry?.action?.tool === "retrieve_context");
  const retrievalResult = retrievalStep?.observation?.result;

  const matches = retrievalResult?.matches || [];
  const structuredResults = getStructuredResults(matches);
  const toolProducts = trace
    .filter((entry) => entry?.action?.tool === "search_products")
    .flatMap((entry) => entry?.observation?.result?.products || []);
  const productsById = new Map(
    [...structuredResults.products, ...toolProducts]
      .filter((product) => product?._id)
      .map((product) => [product._id, product]),
  );

  return {
    matches,
    restaurants: structuredResults.restaurants,
    products: [...productsById.values()],
    contextText: retrievalResult?.contextText || "",
  };
};

export const askSmartBiteAssistant = async ({
  question,
  language = "en",
  conversationHistory = [],
  topK = 5,
  temperature = 0.2,
  maxTokens = 800,
  userId,
}) => {
  const cleanedQuestion = validateQuestion(question);
  const responseLanguage = normalizeLanguage(language);
  const responseLanguageName = getResponseLanguageName(responseLanguage);

  const tools = buildAssistantTools({
    question: cleanedQuestion,
    language: responseLanguage,
    conversationHistory,
    userId,
  });

  const agentResult = await runReactAgent({
    persona: buildSystemPrompt(),
    tools,
    userMessage: buildUserPrompt({
      question: cleanedQuestion,
      contextText: "",
      conversationHistory,
      responseLanguage: responseLanguageName,
    }),
    history: normalizeConversationHistory(conversationHistory).map((message) => ({
      role: message.role,
      content: message.content,
    })),
    userId,
    temperature,
    maxIterations: 4,
  });

  const agentArtifacts = collectAgentArtifacts({ trace: agentResult.trace });

  const answer = agentResult.answer || "I couldn't answer that right now.";

  return {
    question: cleanedQuestion,
    language: responseLanguage,
    answer,
    matches: agentArtifacts.matches,
    restaurants: agentArtifacts.restaurants,
    products: agentArtifacts.products,
    contextText: agentArtifacts.contextText,
    conversationHistory: normalizeConversationHistory(conversationHistory),
    usage: undefined,
    model: undefined,
    requestId: undefined,
  };
};
