import Product from "../../models/product.model.js";
import Restaurant from "../../models/restaurant.model.js";

import { buildProductAiDocument } from "../documents/product.document.js";
import { buildRestaurantAiDocument } from "../documents/restaurant.document.js";

import { createEmbedding } from "../providers/embeddingProvider.service.js";
import {
  upsertAiVectors,
  deleteAiVector,
  deleteAiVectors,
} from "../vectorStores/pinecone.service.js";

const createVectorFromDocument = async (document) => {
  const embedding = await createEmbedding(document.text, "search_document");

  return {
    id: document.id,
    values: embedding,
    metadata: document.metadata,
  };
};

const indexDocuments = async (documents) => {
  if (!Array.isArray(documents) || documents.length === 0) {
    return {
      indexed: 0,
    };
  }

  const vectors = [];

  for (const document of documents) {
    const vector = await createVectorFromDocument(document);
    vectors.push(vector);
  }

  await upsertAiVectors(vectors);

  return {
    indexed: vectors.length,
  };
};

export const indexProductById = async (productId) => {
  const product = await Product.findById(productId).populate("restaurant");

  if (!product) {
    return {
      indexed: 0,
      reason: "Product not found",
    };
  }

  const document = buildProductAiDocument(product);

  return indexDocuments([document]);
};

export const indexRestaurantById = async (restaurantId) => {
  const restaurant = await Restaurant.findById(restaurantId);

  if (!restaurant) {
    return {
      indexed: 0,
      reason: "Restaurant not found",
    };
  }

  const document = buildRestaurantAiDocument(restaurant);

  return indexDocuments([document]);
};

export const indexAllProducts = async () => {
  const products = await Product.find().populate("restaurant");

  const documents = products.map((product) => {
    return buildProductAiDocument(product);
  });

  const result = await indexDocuments(documents);

  return {
    type: "products",
    total: products.length,
    indexed: result.indexed,
  };
};

export const indexAllRestaurants = async () => {
  const restaurants = await Restaurant.find();

  const documents = restaurants.map((restaurant) => {
    return buildRestaurantAiDocument(restaurant);
  });

  const result = await indexDocuments(documents);

  return {
    type: "restaurants",
    total: restaurants.length,
    indexed: result.indexed,
  };
};

export const reindexAllAiData = async () => {
  const restaurantsResult = await indexAllRestaurants();
  const productsResult = await indexAllProducts();

  return {
    restaurants: restaurantsResult,
    products: productsResult,
    totalIndexed: restaurantsResult.indexed + productsResult.indexed,
  };
};

export const removeProductFromAiIndex = async (productId) => {
  const id = `product-${productId}`;

  await deleteAiVector(id);

  return {
    deleted: 1,
    id,
  };
};

export const removeRestaurantFromAiIndex = async (restaurantId) => {
  const id = `restaurant-${restaurantId}`;

  await deleteAiVector(id);

  return {
    deleted: 1,
    id,
  };
};

export const removeAiDocumentsFromIndex = async (ids) => {
  await deleteAiVectors(ids);

  return {
    deleted: ids.length,
    ids,
  };
};


const runAiIndexingSafely = async (taskName, task) => {
  try {
    return await task();
  } catch (error) {
    console.error(`[AI Indexing] ${taskName} failed`, {
      message: error.message,
    });

    return null;
  }
};

export const safeIndexProductById = async (productId) => {
  return runAiIndexingSafely(
    `index product ${productId}`,
    () => indexProductById(productId)
  );
};

export const safeIndexRestaurantById = async (restaurantId) => {
  return runAiIndexingSafely(
    `index restaurant ${restaurantId}`,
    () => indexRestaurantById(restaurantId)
  );
};

export const safeRemoveProductFromAiIndex = async (productId) => {
  return runAiIndexingSafely(
    `remove product ${productId}`,
    () => removeProductFromAiIndex(productId)
  );
};

export const safeRemoveRestaurantFromAiIndex = async (restaurantId) => {
  return runAiIndexingSafely(
    `remove restaurant ${restaurantId}`,
    () => removeRestaurantFromAiIndex(restaurantId)
  );
};
