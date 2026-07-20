import asyncHandler from "express-async-handler";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import Review from "../models/review.model.js";
import { appError } from "../utils/appError.js";
import { localizedValue, getRequestLanguage } from "../utils/localize.js";
import {
  ORDER_STATUS,
  normalizeOrderStatus,
} from "../utils/orderStatus.js";
import {
  CAIRO_TIMEZONE,
  startOfDayCairo,
  cairoDateString,
} from "../utils/timezone.js";

// Orders can have orderStatus stored in either the legacy short format
// ("Delivered") or the current format ("Order Delivered") — see
// utils/orderStatus.js. Mongo can't call normalizeOrderStatus() inside
// a $match, so anywhere we filter/aggregate on "Delivered" we match
// against both spellings instead of just the legacy one. "Cancelled"
// needs no such list — it's spelled identically in both formats.
const DELIVERED_STATUSES = ["Delivered", ORDER_STATUS.DELIVERED];

// ─── helpers ────────────────────────────────────────────────────────────────

// "Today" always means "today in Cairo" — see utils/timezone.js for why
// this can't just be `d.setHours(0,0,0,0)` on the server's local time.
function startOfDay(date = new Date()) {
  return startOfDayCairo(date);
}

function percentChange(today, yesterday) {
  if (yesterday === 0) return today > 0 ? 100 : 0;
  return Math.round(((today - yesterday) / yesterday) * 100);
}

// Fills in missing dates so the chart never has gaps.
function fillChartGaps(startDate, endDate, rows, period) {
  const map = {};
  for (const row of rows) map[row._id] = row;

  const result = [];
  const cursor = new Date(startDate);

  while (cursor <= endDate) {
    const key =
      period === "year"
        ? `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`
        : cairoDateString(cursor);

    result.push({
      date: key,
      revenue: map[key]?.revenue ?? 0,
      orders: map[key]?.orders ?? 0,
    });

    if (period === "year") {
      cursor.setMonth(cursor.getMonth() + 1);
    } else {
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return result;
}

async function getSellerRestaurant(userId, next) {
  const restaurant = await Restaurant.findOne({ owner: userId });
  if (!restaurant) {
    next(new appError("No restaurant profile found for this account", 404));
    return null;
  }
  return restaurant;
}

// ─── GET /api/dashboard/overview ────────────────────────────────────────────
// Single call that feeds every widget on the Overview tab:
//   Stats cards, Orders-by-Status, Recent Orders, Most Ordered Today,
//   Low Stock Alerts, Recent Activity feed.
export const getDashboardOverview = asyncHandler(async (req, res, next) => {
  const restaurant = await getSellerRestaurant(req.user.id, next);
  if (!restaurant) return;

  const rid = restaurant._id;
  const lang = getRequestLanguage(req);
  const todayStart = startOfDay();
  const yesterdayStart = startOfDay(new Date(Date.now() - 86_400_000));

  const [
    todayOrdersCount,
    yesterdayOrdersCount,
    todayRevenueAgg,
    yesterdayRevenueAgg,
    activeCustomersToday,
    ordersByStatus,
    recentOrders,
    mostOrderedToday,
    lowStockAlerts,
    recentReviews,
  ] = await Promise.all([
    // ── Stats cards ──────────────────────────────────────────────────────────
    // Order Credits purchases share the Order collection but are not
    // customer orders — excluded from every dashboard stat/list below.
    Order.countDocuments({
      restaurant: rid,
      orderType: "food_order",
      createdAt: { $gte: todayStart },
    }),

    Order.countDocuments({
      restaurant: rid,
      orderType: "food_order",
      createdAt: { $gte: yesterdayStart, $lt: todayStart },
    }),

    // Revenue = أوردرات Delivered فقط (مكتملة فعلاً)
    Order.aggregate([
      {
        $match: {
          restaurant: rid,
          orderStatus: { $in: DELIVERED_STATUSES },
          createdAt: { $gte: todayStart },
        },
      },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]),

    Order.aggregate([
      {
        $match: {
          restaurant: rid,
          orderStatus: { $in: DELIVERED_STATUSES },
          createdAt: { $gte: yesterdayStart, $lt: todayStart },
        },
      },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]),

    // Unique customers who placed at least one order today
    Order.distinct("user", {
      restaurant: rid,
      orderType: "food_order",
      createdAt: { $gte: todayStart },
    }),

    // ── Orders by Status (today) ──────────────────────────────────────────────
    Order.aggregate([
      {
        $match: {
          restaurant: rid,
          orderType: "food_order",
          createdAt: { $gte: todayStart },
        },
      },
      { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
    ]),

    // ── Recent Orders (last 5) ────────────────────────────────────────────────
    Order.find({ restaurant: rid, orderType: "food_order" })
      .populate("user", "firstName lastName")
      .sort({ createdAt: -1 })
      .limit(5)
      .select(
        "orderNumber customerName totalAmount orderStatus status createdAt user",
      ),

    // ── Most Ordered Today ────────────────────────────────────────────────────
    Order.aggregate([
      {
        $match: {
          restaurant: rid,
          orderType: "food_order",
          createdAt: { $gte: todayStart },
        },
      },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.product",
          name: { $first: "$items.name" },
          totalQty: { $sum: "$items.quantity" },
          totalRevenue: {
            $sum: { $multiply: ["$items.quantity", "$items.price"] },
          },
        },
      },
      { $sort: { totalQty: -1 } },
      { $limit: 5 },
    ]),

    // ── Low Stock Alerts (stock ≤ 5) ─────────────────────────────────────────
    Product.find({ restaurant: rid, stock: { $lte: 5 }, isAvailable: true })
      .select("name stock category")
      .sort({ stock: 1 })
      .limit(5),

    // ── Recent Reviews (for activity feed) ───────────────────────────────────
    Review.find({ restaurant: rid })
      .populate("customer", "firstName lastName")
      .sort({ createdAt: -1 })
      .limit(3)
      .select("rating comment sentiment createdAt customer"),
  ]);

  // Process stats
  const todayRevenue = todayRevenueAgg[0]?.total ?? 0;
  const yesterdayRevenue = yesterdayRevenueAgg[0]?.total ?? 0;

  const statusMap = {};
  for (const row of ordersByStatus) {
    // Merge legacy and current-format rows into one bucket (e.g. "New"
    // and "Order Confirmed" both roll up under "Order Confirmed") so
    // the donut chart doesn't show the same status twice with a split
    // count.
    const normalized = normalizeOrderStatus(row._id);
    statusMap[normalized] = (statusMap[normalized] || 0) + row.count;
  }

  // Localize names picked up from the aggregation / product docs so the
  // client never receives a raw { en, ar } object where it expects text
  // (see utils/localize.js — every other controller does this before
  // sending a response; this one previously didn't, which is what was
  // producing "[object Object]" in the activity feed and low-stock list).
  const mostOrderedLocalized = mostOrderedToday.map((row) => ({
    ...row,
    name: localizedValue(row.name, lang),
  }));

  const lowStockLocalized = lowStockAlerts.map((p) => {
    const obj = p.toObject();
    return { ...obj, name: localizedValue(obj.name, lang) };
  });

  // Build activity feed by merging recent orders + reviews, sorted by time.
  const activity = [
    ...recentOrders.map((o) => ({
      type: "order",
      title: `Order #${o.orderNumber} from ${o.customerName}`,
      status: o.orderStatus,
      time: o.createdAt,
    })),
    ...recentReviews.map((r) => ({
      type: "review",
      title: `${r.rating}★ review from ${r.customer?.firstName ?? "Customer"}`,
      status: r.sentiment,
      time: r.createdAt,
    })),
    ...lowStockLocalized.map((p) => ({
      type: "stock",
      title: `Low stock: ${p.name} — only ${p.stock} left`,
      status: "warning",
      time: new Date(),
    })),
  ]
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .slice(0, 8);

  res.status(200).json({
    success: true,
    data: {
      // ── Stats cards ──
      stats: {
        todayOrders: {
          count: todayOrdersCount,
          changePercent: percentChange(todayOrdersCount, yesterdayOrdersCount),
        },
        todayRevenue: {
          amount: todayRevenue,
          changePercent: percentChange(todayRevenue, yesterdayRevenue),
        },
        activeCustomersToday: activeCustomersToday.length,
        rating: {
          avg: restaurant.rating,
          total: restaurant.numReviews,
        },
      },

      // ── Donut chart ──
      // statusMap keys are now normalized (see the loop above), so read
      // them back out using the same normalized status constants.
      ordersByStatus: {
        New: statusMap[ORDER_STATUS.CONFIRMED] ?? 0,
        Preparing: statusMap[ORDER_STATUS.PREPARING] ?? 0,
        "On Delivery": statusMap[ORDER_STATUS.OUT_FOR_DELIVERY] ?? 0,
        Delivered: statusMap[ORDER_STATUS.DELIVERED] ?? 0,
        Cancelled: statusMap[ORDER_STATUS.CANCELLED] ?? 0,
      },

      recentOrders,
      mostOrderedToday: mostOrderedLocalized,
      lowStockAlerts: lowStockLocalized,
      activityFeed: activity,
    },
  });
});

// ─── GET /api/dashboard/revenue?period=week|month|year ──────────────────────
// Feeds the Revenue chart with the correct time-series data per period.
export const getRevenueChart = asyncHandler(async (req, res, next) => {
  const restaurant = await getSellerRestaurant(req.user.id, next);
  if (!restaurant) return;

  const period = ["week", "month", "year", "last30"].includes(req.query.period)
    ? req.query.period
    : "week";

  const now = new Date();
  let startDate;
  let groupFormat;

  if (period === "week") {
    // آخر 7 أيام
    startDate = startOfDay(new Date(Date.now() - 6 * 86_400_000));
    groupFormat = "%Y-%m-%d";
  } else if (period === "last30") {
    // آخر 30 يوم
    startDate = startOfDay(new Date(Date.now() - 29 * 86_400_000));
    groupFormat = "%Y-%m-%d";
  } else if (period === "month") {
    startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    groupFormat = "%Y-%m-%d";
  } else {
    // year — group by month
    startDate = new Date(now.getFullYear(), 0, 1);
    groupFormat = "%Y-%m";
  }

  const rows = await Order.aggregate([
    {
      $match: {
        restaurant: restaurant._id,
        orderType: "food_order", // Order Credits purchases excluded
        orderStatus: { $in: DELIVERED_STATUSES }, // فقط الأوردرات المكتملة
        createdAt: { $gte: startDate },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: {
            format: groupFormat,
            date: "$createdAt",
            timezone: CAIRO_TIMEZONE,
          },
        },
        revenue: { $sum: "$totalAmount" },
        orders: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const endDate = period === "year" ? new Date(now.getFullYear(), 11, 31) : now;

  res.status(200).json({
    success: true,
    period,
    data: fillChartGaps(startDate, endDate, rows, period),
  });
});

// ─── GET /api/dashboard/daily-report ────────────────────────────────────────
// Returns all orders placed today for the authenticated restaurant admin.
// Used by the "Export Report" button in the dashboard.
export const getDailyReport = asyncHandler(async (req, res, next) => {
  const restaurant = await getSellerRestaurant(req.user.id, next);
  if (!restaurant) return;

  const rid = restaurant._id;
  const lang = getRequestLanguage(req);
  const todayStart = startOfDay();
  const now = new Date();

  // All of today's orders regardless of status (Order Credits
  // purchases excluded — this report is about customer orders).
  const orders = await Order.find({
    restaurant: rid,
    orderType: "food_order",
    createdAt: { $gte: todayStart, $lte: now },
  })
    .populate("user", "firstName lastName email")
    .sort({ createdAt: -1 });

  // Aggregate totals
  const delivered = orders.filter(
    (o) => normalizeOrderStatus(o.orderStatus) === ORDER_STATUS.DELIVERED,
  );
  const cancelled = orders.filter(
    (o) => normalizeOrderStatus(o.orderStatus) === ORDER_STATUS.CANCELLED,
  );
  const pending = orders.filter(
    (o) =>
      ![ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED].includes(
        normalizeOrderStatus(o.orderStatus),
      ),
  );
  const totalRevenue = delivered.reduce((s, o) => s + (o.totalAmount || 0), 0);

  // Best-selling items today
  const itemMap = {};
  for (const order of delivered) {
    for (const item of order.items) {
      const key = localizedValue(item.name, lang);
      if (!itemMap[key]) itemMap[key] = { name: key, qty: 0, revenue: 0 };
      itemMap[key].qty += item.quantity;
      itemMap[key].revenue += item.price * item.quantity;
    }
  }
  const topItems = Object.values(itemMap)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 10);

  res.status(200).json({
    generatedAt: now.toISOString(),
    restaurantName: localizedValue(restaurant.name, lang),
    restaurantLocation: localizedValue(restaurant.location, lang),
    date: todayStart.toISOString().slice(0, 10),
    summary: {
      total: orders.length,
      delivered: delivered.length,
      cancelled: cancelled.length,
      pending: pending.length,
      totalRevenue,
    },
    topItems,
    orders: orders.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      status: o.orderStatus,
      customer: o.user
        ? `${o.user.firstName} ${o.user.lastName}`
        : o.customerName || "—",
      customerEmail: o.user?.email || "—",
      phone: o.phone || "—",
      address: o.address || "—",
      items: o.items.map((i) => ({
        name: localizedValue(i.name, lang),
        qty: i.quantity,
        price: i.price,
        subtotal: i.quantity * i.price,
      })),
      totalAmount: o.totalAmount || 0,
      createdAt: o.createdAt,
    })),
  });
});
