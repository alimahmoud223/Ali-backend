import Product from "../../../models/product.model.js";
import Restaurant from "../../../models/restaurant.model.js";
import {
  localizedValue,
  localizedSearchFilter,
} from "../../../utils/localize.js";

const toProductSummary = (product, language) => {
  const restaurant = product.restaurant;

  return {
    id: product._id.toString(),
    name: localizedValue(product.name, language),
    category: localizedValue(product.category, language),
    price: product.price,
    isAvailable: product.isAvailable,
    stock: product.stock,
    calories: product.calories ?? null,
    Protein: product.Protein ?? null,
    vegan: Boolean(product.vegan),
    glutenFree: Boolean(product.glutenFree),
    diabetesFriendly: Boolean(product.diabetesFriendly),
    fastingFriendly: Boolean(product.fastingFriendly),
    restaurantId:
      restaurant && typeof restaurant === "object"
        ? restaurant._id.toString()
        : restaurant?.toString() || null,
    restaurantName:
      restaurant && typeof restaurant === "object"
        ? localizedValue(restaurant.name, language)
        : null,
  };
};

const toRestaurantSummary = (restaurant, language) => {
  return {
    id: restaurant._id.toString(),
    name: localizedValue(restaurant.name, language),
    location: localizedValue(restaurant.location, language),
    rating: restaurant.rating,
    deliveryTime: restaurant.deliveryTime,
    status: restaurant.status,
    isFeatured: restaurant.isFeatured,
  };
};

const clampLimit = (value, fallback, max) => {
  const parsed = Number(value) || fallback;
  return Math.max(1, Math.min(parsed, max));
};

const toFiniteNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const addNutritionFilter = (filter, field, minimum, maximum) => {
  const min = toFiniteNumber(minimum);
  const max = toFiniteNumber(maximum);

  if (min === null && max === null) return false;

  filter[field] = { $type: "number" };
  if (min !== null) filter[field].$gte = min;
  if (max !== null) filter[field].$lte = max;
  return true;
};

export const buildMenuAgentTools = ({ language = "en" } = {}) => {
  return [
    {
      name: "search_products",
      description:
        "Search available menu items by keyword and optional price, dietary, or nutrition filters. For nutrition filters use minProtein/maxProtein for the production Product.Protein field (capital P), plus calories, carbs, and fat bounds.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "keyword to match against item name, description, or ingredients",
          },
          maxPrice: {
            type: "number",
            description: "optional maximum price in EGP",
          },
          restaurantId: {
            type: "string",
            description: "optional restaurant id to limit results",
          },
          vegan: { type: "boolean" },
          glutenFree: { type: "boolean" },
          diabetesFriendly: { type: "boolean" },
          fastingFriendly: { type: "boolean" },
          minCalories: { type: "number" },
          maxCalories: { type: "number" },
          minProtein: { type: "number" },
          maxProtein: { type: "number" },
          minCarbs: { type: "number" },
          maxCarbs: { type: "number" },
          minFat: { type: "number" },
          maxFat: { type: "number" },
          limit: {
            type: "number",
            description: "max results, default 8, max 20",
          },
        },
        required: ["query"],
      },
      execute: async (args) => {
        const filter = { isAvailable: true };

        if (args.query) {
          const nameOr = localizedSearchFilter("name", args.query).$or;
          const descriptionOr = localizedSearchFilter(
            "description",
            args.query,
          ).$or;
          const ingredientsOr = localizedSearchFilter(
            "ingredients",
            args.query,
          ).$or;
          filter.$or = [...nameOr, ...descriptionOr, ...ingredientsOr];
        }
        if (args.restaurantId) filter.restaurant = args.restaurantId;
        if (typeof args.maxPrice === "number")
          filter.price = { $lte: args.maxPrice };
        if (typeof args.vegan === "boolean") filter.vegan = args.vegan;
        if (typeof args.glutenFree === "boolean")
          filter.glutenFree = args.glutenFree;
        if (typeof args.diabetesFriendly === "boolean") {
          filter.diabetesFriendly = args.diabetesFriendly;
        }
        if (typeof args.fastingFriendly === "boolean") {
          filter.fastingFriendly = args.fastingFriendly;
        }

        const hasNutritionFilter = [
          addNutritionFilter(filter, "calories", args.minCalories, args.maxCalories),
          addNutritionFilter(filter, "Protein", args.minProtein, args.maxProtein),
          addNutritionFilter(filter, "carbs", args.minCarbs, args.maxCarbs),
          addNutritionFilter(filter, "fat", args.minFat, args.maxFat),
        ].some(Boolean);

        const limit = clampLimit(args.limit, 8, 20);

        const products = await Product.find(filter)
          .populate("restaurant")
          .limit(limit);

        if (products.length === 0) {
          if (hasNutritionFilter) {
            console.warn("Menu Agent nutrition search returned no products", {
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
          return { count: 0, items: [] };
        }

        return {
          count: products.length,
          items: products.map((product) => toProductSummary(product, language)),
        };
      },
    },
    {
      name: "get_product_details",
      description:
        "Get full details for a single product by id: description, ingredients, allergens, nutrition, sizes, and addons.",
      parameters: {
        type: "object",
        properties: { productId: { type: "string" } },
        required: ["productId"],
      },
      execute: async (args) => {
        const product = await Product.findById(args.productId).populate(
          "restaurant",
        );

        if (!product) {
          return { error: "Product not found" };
        }

        return {
          ...toProductSummary(product, language),
          description: localizedValue(product.description, language),
          ingredients: (product.ingredients || []).map((ingredient) =>
            localizedValue(ingredient, language),
          ),
          allergens: localizedValue(product.allergens, language),
          preparationTime: product.PreparationTime,
          sizes: (product.sizes || []).map((size) => ({
            size: localizedValue(size.size, language),
            price: size.price,
          })),
          addons: (product.addons || []).map((addon) => ({
            name: localizedValue(addon.name, language),
            price: addon.price,
          })),
        };
      },
    },
    {
      name: "list_restaurant_menu",
      description:
        "List available menu items for a specific restaurant, optionally filtered by category.",
      parameters: {
        type: "object",
        properties: {
          restaurantId: { type: "string" },
          category: { type: "string" },
          limit: { type: "number" },
        },
        required: ["restaurantId"],
      },
      execute: async (args) => {
        const filter = { restaurant: args.restaurantId, isAvailable: true };

        if (args.category) {
          Object.assign(
            filter,
            localizedSearchFilter("category", args.category),
          );
        }

        const limit = clampLimit(args.limit, 15, 30);
        const products = await Product.find(filter).limit(limit);

        return {
          count: products.length,
          items: products.map((product) => toProductSummary(product, language)),
        };
      },
    },
    {
      name: "search_restaurants",
      description:
        "Search active restaurants by name or location keyword, optionally filtered by minimum rating.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          minRating: { type: "number" },
          limit: { type: "number" },
        },
        required: ["query"],
      },
      execute: async (args) => {
        const filter = { status: "active" };

        if (args.query) {
          const nameOr = localizedSearchFilter("name", args.query).$or;
          const locationOr = localizedSearchFilter("location", args.query).$or;
          filter.$or = [...nameOr, ...locationOr];
        }
        if (typeof args.minRating === "number") {
          filter.rating = { $gte: args.minRating };
        }

        const limit = clampLimit(args.limit, 8, 20);
        const restaurants = await Restaurant.find(filter).limit(limit);

        return {
          count: restaurants.length,
          items: restaurants.map((restaurant) =>
            toRestaurantSummary(restaurant, language),
          ),
        };
      },
    },
    {
      name: "get_restaurant_details",
      description:
        "Get details for a single restaurant by id, including description and working hours.",
      parameters: {
        type: "object",
        properties: { restaurantId: { type: "string" } },
        required: ["restaurantId"],
      },
      execute: async (args) => {
        const restaurant = await Restaurant.findById(args.restaurantId);

        if (!restaurant) {
          return { error: "Restaurant not found" };
        }

        return {
          ...toRestaurantSummary(restaurant, language),
          description: localizedValue(restaurant.description, language),
          workingHours: restaurant.workingHours,
        };
      },
    },
  ];
};
