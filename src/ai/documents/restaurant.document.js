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

const formatWorkingHours = (workingHours) => {
  if (!Array.isArray(workingHours) || workingHours.length === 0) {
    return "Not specified";
  }

  return workingHours
    .map((item) => {
      const status = item.isOpen === false ? "closed" : `${item.open} to ${item.close}`;
      return `${item.day}: ${status}`;
    })
    .join("; ");
};

export const buildRestaurantAiDocument = (restaurant, { language = "en" } = {}) => {
  const restaurantId = restaurant._id.toString();
  const restaurantName = cleanLocalizedValue(restaurant.name, language);
  const description = cleanLocalizedValue(restaurant.description, language);
  const location = cleanLocalizedValue(restaurant.location, language);

  const text = [
    `Document type: Restaurant`,
    `Restaurant name: ${restaurantName}`,
    `Description: ${description}`,
    `Location: ${location}`,
    `Rating: ${cleanValue(restaurant.rating, "0")} out of 5`,
    `Delivery time: ${cleanValue(restaurant.deliveryTime)}`,
    `Featured: ${formatBoolean(restaurant.isFeatured)}`,
    `Status: ${cleanValue(restaurant.status)}`,
    `Accepts online orders: ${formatBoolean(restaurant.acceptOnlineOrders)}`,
    `Delivery available: ${formatBoolean(restaurant.isDeliveryAvailable)}`,
    `Working hours: ${formatWorkingHours(restaurant.workingHours)}`,
    `Commission rate: ${cleanValue(restaurant.commissionRate, "0")} percent`,
    `Max orders: ${cleanValue(restaurant.maxOrders, "0")}`,
  ].join("\n");

  return {
    id: `restaurant-${restaurantId}`,
    text,
    metadata: {
      sourceType: "restaurant",
      sourceId: restaurantId,
      restaurantId,
      restaurantName,
      title: restaurantName,
      location,
      status: cleanValue(restaurant.status),
      acceptsOnlineOrders: Boolean(restaurant.acceptOnlineOrders),
      isDeliveryAvailable: Boolean(restaurant.isDeliveryAvailable),
      isFeatured: Boolean(restaurant.isFeatured),
      rating: Number(restaurant.rating || 0),
    },
  };
};
