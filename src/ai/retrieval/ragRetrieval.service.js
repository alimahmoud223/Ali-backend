import Product from "../../models/product.model.js";
import Restaurant from "../../models/restaurant.model.js";
import { localizedValue } from "../../utils/localize.js";

import { buildProductAiDocument } from "../documents/product.document.js";
import { buildRestaurantAiDocument } from "../documents/restaurant.document.js";

import { createEmbedding } from "../providers/embeddingProvider.service.js";
import { queryAiVectors } from "../vectorStores/pinecone.service.js";

const getMatchSource = (match) => {
  const metadata = match.metadata || {};

  return {
    sourceType: metadata.sourceType,
    sourceId: metadata.sourceId,
  };
};

const buildMatchMap = (matches) => {
  const map = new Map();

  matches.forEach((match) => {
    const { sourceType, sourceId } = getMatchSource(match);

    if (!sourceType || !sourceId) return;

    map.set(`${sourceType}:${sourceId}`, match);
  });

  return map;
};

const getSourceIds = (matches, sourceType) => {
  return matches
    .filter((match) => match.metadata?.sourceType === sourceType)
    .map((match) => match.metadata?.sourceId)
    .filter(Boolean);
};

const hydrateProductMatches = async (matches, matchMap, language) => {
  const productIds = getSourceIds(matches, "product");

  if (productIds.length === 0) {
    return [];
  }

  const products = await Product.find({
    _id: { $in: productIds },
  }).populate("restaurant");

  return products.map((product) => {
    const document = buildProductAiDocument(product, { language });
    const match = matchMap.get(`product:${product._id.toString()}`);
    const restaurant = product.restaurant;
    const restaurantId =
      restaurant && typeof restaurant === "object"
        ? restaurant._id.toString()
        : restaurant?.toString() || null;
    const restaurantName =
      restaurant && typeof restaurant === "object"
        ? document.metadata.restaurantName
        : null;

    return {
      id: document.id,
      score: match?.score || 0,
      sourceType: "product",
      sourceId: product._id.toString(),
      title: document.metadata.title,
      text: document.text,
      metadata: document.metadata,
      data: {
        _id: product._id.toString(),
        name: document.metadata.title,
        image: product.image || null,
        description: document.metadata.description,
        price: product.price,
        category: document.metadata.category,
        isAvailable: Boolean(product.isAvailable),
        availability: Boolean(product.isAvailable),
        stock: Number(product.stock || 0),
        restaurant: restaurantId,
        restaurantId,
        restaurantName,
      },
    };
  });
};

const hydrateRestaurantMatches = async (matches, matchMap, language) => {
  const restaurantIds = getSourceIds(matches, "restaurant");

  if (restaurantIds.length === 0) {
    return [];
  }

  const restaurants = await Restaurant.find({
    _id: { $in: restaurantIds },
  });

  return restaurants.map((restaurant) => {
    const document = buildRestaurantAiDocument(restaurant, { language });
    const match = matchMap.get(`restaurant:${restaurant._id.toString()}`);

    return {
      id: document.id,
      score: match?.score || 0,
      sourceType: "restaurant",
      sourceId: restaurant._id.toString(),
      title: document.metadata.title,
      text: document.text,
      metadata: document.metadata,
      data: {
        _id: restaurant._id.toString(),
        name: document.metadata.title,
        image: restaurant.image || null,
        description: localizedValue(restaurant.description, language),
        rating: restaurant.rating,
        deliveryTime: restaurant.deliveryTime,
        status: restaurant.status,
        categories: [],
        location: localizedValue(restaurant.location, language),
        isFeatured: Boolean(restaurant.isFeatured),
      },
    };
  });
};

const sortByScoreDesc = (items) => {
  return items.sort((a, b) => b.score - a.score);
};

export const hydrateAiMatches = async (matches = [], { language = "en" } = {}) => {
  if (!Array.isArray(matches) || matches.length === 0) {
    return [];
  }

  const matchMap = buildMatchMap(matches);

  const [products, restaurants] = await Promise.all([
    hydrateProductMatches(matches, matchMap, language),
    hydrateRestaurantMatches(matches, matchMap, language),
  ]);

  return sortByScoreDesc([...products, ...restaurants]);
};

export const retrieveRelevantAiContext = async ({
  query,
  language = "en",
  topK = 6,
  filter,
}) => {
  if (typeof query !== "string" || !query.trim()) {
    throw new Error("query must be a non-empty string");
  }

  const queryEmbedding = await createEmbedding(query.trim(), "search_query");

  const vectorResult = await queryAiVectors({
    vector: queryEmbedding,
    topK,
    filter,
    includeMetadata: true,
  });

  const matches = vectorResult.matches || [];
  const hydratedMatches = await hydrateAiMatches(matches, { language });

  return {
    query: query.trim(),
    matches: hydratedMatches,
    contextText: hydratedMatches.map((match) => match.text).join("\n\n---\n\n"),
  };
};
