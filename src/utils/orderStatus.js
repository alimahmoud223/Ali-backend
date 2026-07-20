export const ORDER_STATUS = {
  CONFIRMED: "Order Confirmed",
  PREPARING: "Order Preparing",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Order Delivered",
  CANCELLED: "Cancelled",
};

export const ORDER_STATUS_FLOW = [
  ORDER_STATUS.CONFIRMED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.OUT_FOR_DELIVERY,
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.CANCELLED,
];

export const LEGACY_ORDER_STATUS_MAP = {
  New: ORDER_STATUS.CONFIRMED,
  Preparing: ORDER_STATUS.PREPARING,
  "On Delivery": ORDER_STATUS.OUT_FOR_DELIVERY,
  Delivered: ORDER_STATUS.DELIVERED,
};

export function normalizeOrderStatus(status) {
  return LEGACY_ORDER_STATUS_MAP[status] || status;
}
