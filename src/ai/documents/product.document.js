import { localizedValue } from "../../utils/localize.js";

const cleanValue = (value, fallback = "Not specified") => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  return String(value).trim();
};

const cleanLocalizedValue = (value, language, fallback = "Not specified") => {
  return cleanValue(localizedValue(value, language), fallback);
};

const formatBoolean = (value) => {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "Not specified";
};

const formatIngredients = (ingredients, language) => {
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    return "Not specified";
  }

  const localizedIngredients = ingredients
    .map((ingredient) => cleanLocalizedValue(ingredient, language, ""))
    .filter(Boolean);

  return localizedIngredients.length > 0
    ? localizedIngredients.join(", ")
    : "Not specified";
};

const getRestaurantName = (restaurant, language) => {
  if (!restaurant) return "Not specified";

  if (typeof restaurant === "object" && restaurant.name) {
    return localizedValue(restaurant.name, language);
  }

  return "Not specified";
};

const getRestaurantStatus = (restaurant) => {
  if (!restaurant || typeof restaurant !== "object") {
    return "Not specified";
  }

  return cleanValue(restaurant.status);
};

const getRestaurantDeliveryTime = (restaurant) => {
  if (!restaurant || typeof restaurant !== "object") {
    return "Not specified";
  }

  return cleanValue(restaurant.deliveryTime);
};

const getRestaurantId = (restaurant) => {
  if (!restaurant) return null;

  if (typeof restaurant === "object" && restaurant._id) {
    return restaurant._id.toString();
  }

  return restaurant.toString();
};

const formatLocalizedOptions = (items, language, label) => {
  if (!Array.isArray(items) || items.length === 0) {
    return "Not specified";
  }

  const options = items
    .map((item) => {
      const name = cleanLocalizedValue(item.name || item.size, language, "");
      const price = cleanValue(item.price, "");
      return name && price ? `${name}: ${price} EGP` : "";
    })
    .filter(Boolean);

  return options.length > 0 ? options.join(", ") : `No ${label} specified`;
};

export const buildProductAiDocument = (product, { language = "en" } = {}) => {
  const restaurantName = getRestaurantName(product.restaurant, language);
  const restaurantId = getRestaurantId(product.restaurant);
  const restaurantStatus = getRestaurantStatus(product.restaurant);
  const restaurantDeliveryTime = getRestaurantDeliveryTime(product.restaurant);

  const productId = product._id.toString();
  const productName = cleanLocalizedValue(product.name, language);
  const category = cleanLocalizedValue(product.category, language);
  const description = cleanLocalizedValue(product.description, language);
  const allergens = cleanLocalizedValue(product.allergens, language);

  const text = [
    `Document type: Product`,
    `Product name: ${productName}`,
    `Restaurant: ${cleanValue(restaurantName)}`,
    `Restaurant status: ${restaurantStatus}`,
    `Restaurant delivery time: ${restaurantDeliveryTime}`,
    `Category: ${category}`,
    `Description: ${description}`,
    `Price: ${cleanValue(product.price)} EGP`,
    `Base price: ${cleanValue(product.basePrice)} EGP`,
    `Discount active: ${formatBoolean(product.discount?.isActive)}`,
    `Discount percentage: ${cleanValue(product.discount?.percentage, "0")} percent`,
    `Stock: ${cleanValue(product.stock, "0")}`,
    `Available: ${formatBoolean(product.isAvailable)}`,
    `Preparation time: ${cleanValue(product.PreparationTime)}`,
    `Calories: ${cleanValue(product.calories)}`,
    `Protein: ${cleanValue(product.Protein)}`,
    `Carbs: ${cleanValue(product.carbs)}`,
    `Fat: ${cleanValue(product.fat)}`,
    `Ingredients: ${formatIngredients(product.ingredients, language)}`,
    `Allergens: ${allergens}`,
    `Sizes: ${formatLocalizedOptions(product.sizes, language, "sizes")}`,
    `Add-ons: ${formatLocalizedOptions(product.addons, language, "add-ons")}`,
    `Fasting friendly: ${formatBoolean(product.fastingFriendly)}`,
    `Diabetes friendly: ${formatBoolean(product.diabetesFriendly)}`,
    `Gluten free: ${formatBoolean(product.glutenFree)}`,
    `Vegan: ${formatBoolean(product.vegan)}`,
  ].join("\n");

  return {
    id: `product-${productId}`,
    text,
    metadata: {
      sourceType: "product",
      sourceId: productId,
      restaurantId,
      restaurantName,
      restaurantStatus,
      title: productName,
      description,
      category,
      price: Number(product.price || 0),
      isAvailable: Boolean(product.isAvailable),
      stock: Number(product.stock || 0),
    },
  };
};
