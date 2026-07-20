import Restaurant from "../models/restaurant.model.js";
import Order from "../models/order.model.js";
import User from "../models/user.model.js";
import Product from "../models/product.model.js";
import OrderLimitRequest from "../models/orderLimitRequest.model.js";
import mongoose from "mongoose";
import { appError } from "../utils/appError.js";
import asyncHandler from "express-async-handler";
import { getRequestLanguage, localizeList, localizeObject } from "../utils/localize.js";
import {
  safeIndexProductById as indexProductById,
  safeIndexRestaurantById as indexRestaurantById,
  safeRemoveProductFromAiIndex as removeProductFromAiIndex,
} from "../ai/indexing/ragIndexing.service.js";

// GET /admin/restaurants
export const getRestaurantsStats = asyncHandler(async (req, res) => {
  const restaurants = await Restaurant.find().populate("owner", "firstName lastName email");
  const language = getRequestLanguage(req);

  const stats = await Promise.all(
    restaurants.map(async (restaurant) => {
      const orders = await Order.find({
        restaurant: restaurant._id,
        status: "paid",
      });

      const totalOrders = orders.length;
      const totalRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0);
      const ourProfit = (totalRevenue * restaurant.commissionRate) / 100;

      return {
        _id: restaurant._id,
        name: localizeObject(restaurant, language).name,
        image: restaurant.image,
        location: localizeObject(restaurant, language).location,
        status: restaurant.status,
        subscriptionEndDate: restaurant.subscriptionEndDate,
        commissionRate: restaurant.commissionRate,
        workingHours: restaurant.workingHours,
        isFeatured: restaurant.isFeatured,
        owner: restaurant.owner,
        totalOrders,
        totalRevenue,
        ourProfit,
      };
    })
  );

  res.status(200).json({
    success: true,
    count: stats.length,
    data: stats,
  });
});

// GET /admin/restaurants/:id/stats
export const getRestaurantStats = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id).populate(
    "owner",
    "firstName lastName email phoneNumbers"
  );

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  const orders = await Order.find({
    restaurant: restaurant._id,
    status: "paid",
  }).sort({ createdAt: -1 });

  const totalOrders = orders.length;
  const totalRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0);
  const ourProfit = (totalRevenue * restaurant.commissionRate) / 100;

  res.status(200).json({
    success: true,
    data: {
      restaurant: localizeObject(restaurant, getRequestLanguage(req)),
      stats: {
        totalOrders,
        totalRevenue,
        ourProfit,
        commissionRate: restaurant.commissionRate,
      },
      recentOrders: localizeList(orders.slice(0, 10), getRequestLanguage(req)),
    },
  });
});

// PATCH /admin/restaurants/:id/suspend
export const suspendRestaurant = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  if (restaurant.status === "suspended") {
    return next(new appError(req.t("restaurant.notAvailable"), 400));
  }

  restaurant.status = "suspended";
  await restaurant.save();
  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.suspended"),
    data: localizeObject(restaurant, getRequestLanguage(req)),
  });
});

// PATCH /admin/restaurants/:id/unsuspend
export const unsuspendRestaurant = asyncHandler(async (req, res, next) => {
  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  if (restaurant.status === "active") {
    return next(new appError(req.t("restaurant.alreadyActive"), 400));
  }

  restaurant.status = "active";
  await restaurant.save();
  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.activated"),
    data: localizeObject(restaurant, getRequestLanguage(req)),
  });
});

// PATCH /admin/restaurants/:id/subscription
export const extendSubscription = asyncHandler(async (req, res, next) => {
  const { months } = req.body;

  if (!months || months < 1) {
    return next(new appError(req.t("restaurant.validMonths"), 400));
  }

  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  const currentEnd =
    restaurant.subscriptionEndDate && restaurant.subscriptionEndDate > new Date()
      ? restaurant.subscriptionEndDate
      : new Date();

  const newEndDate = new Date(currentEnd);
  newEndDate.setMonth(newEndDate.getMonth() + months);

  restaurant.subscriptionEndDate = newEndDate;
  restaurant.status = "active";
  await restaurant.save();
  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.subscriptionExtended", { months }),
    data: {
      restaurantId: restaurant._id,
      name: localizeObject(restaurant, getRequestLanguage(req)).name,
      subscriptionEndDate: restaurant.subscriptionEndDate,
    },
  });
});

// PATCH /admin/restaurants/:id/commission
export const updateCommission = asyncHandler(async (req, res, next) => {
  const { commissionRate } = req.body;

  if (commissionRate === undefined || commissionRate < 0 || commissionRate > 100) {
    return next(new appError(req.t("restaurant.commissionRange"), 400));
  }

  const restaurant = await Restaurant.findById(req.params.id);

  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  restaurant.commissionRate = commissionRate;
  await restaurant.save();
  await indexRestaurantById(restaurant._id);

  res.status(200).json({
    success: true,
    message: req.t("restaurant.commissionUpdated"),
    data: {
      restaurantId: restaurant._id,
      name: localizeObject(restaurant, getRequestLanguage(req)).name,
      commissionRate: restaurant.commissionRate,
    },
  });
});

// GET /admin/stats
export const getDashboardStats = asyncHandler(async (req, res) => {
  const [
    totalRestaurants,
    activeRestaurants,
    suspendedRestaurants,
    totalUsers,
    totalOrders,
    paidOrders,
  ] = await Promise.all([
    Restaurant.countDocuments(),
    Restaurant.countDocuments({ status: "active" }),
    Restaurant.countDocuments({ status: "suspended" }),
    User.countDocuments(),
    Order.countDocuments(),
    Order.countDocuments({ status: "paid" }),
  ]);

  // Revenue
  const revenueData = await Order.aggregate([
    { $match: { status: "paid" } },
    {
      $group: {
        _id: null,
        totalRevenue: { $sum: "$totalAmount" },
      },
    },
  ]);

  const totalRevenue = revenueData[0]?.totalRevenue || 0;

  // Profit
  const paidOrdersList = await Order.find({ status: "paid" }).populate(
    "restaurant",
    "commissionRate"
  );

  let totalProfit = 0;

  paidOrdersList.forEach((order) => {
    const commission = order.restaurant?.commissionRate || 0;
    totalProfit += (order.totalAmount * commission) / 100;
  });

  // Latest registered users
  const latestUsers = await User.find()
    .select("firstName lastName email img createdAt")
    .sort({ createdAt: -1 })
    .limit(5);

  // Most recent orders
  const recentOrders = await Order.find()
    .sort({ createdAt: -1 })
    .limit(5);

  // Top restaurants by revenue (based on paid orders)
  const topRestaurantsAgg = await Order.aggregate([
    { $match: { status: "paid" } },
    {
      $group: {
        _id: "$restaurant",
        totalRevenue: { $sum: "$totalAmount" },
      },
    },
    { $sort: { totalRevenue: -1 } },
    { $limit: 5 },
  ]);

  const topRestaurants = await Promise.all(
    topRestaurantsAgg.map(async (entry) => {
      const restaurant = await Restaurant.findById(entry._id).select("name image");
      return {
        _id: entry._id,
        name: restaurant?.name || "Deleted Restaurant",
        image: restaurant?.image,
        totalRevenue: entry.totalRevenue,
      };
    })
  );

  res.status(200).json({
    success: true,
    data: {
      totalRestaurants,
      activeRestaurants,
      suspendedRestaurants,
      totalUsers,
      totalOrders,
      paidOrders,
      totalRevenue,
      totalProfit: Number(totalProfit.toFixed(2)),
      latestUsers,
      recentOrders,
      topRestaurants,
    },
  });
});





// GET /admin/users
export const getUsers = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20 } = req.query;

  const pageNumber = Math.max(Number(page), 1);
  const limitNumber = Math.min(Math.max(Number(limit), 1), 50);
  const skip = (pageNumber - 1) * limitNumber;

  const totalUsers = await User.countDocuments();

  const users = await User.find()
.select("firstName lastName email img roles status isVerified createdAt phoneNumbers")    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limitNumber);

  res.status(200).json({
    success: true,
    pagination: {
      currentPage: pageNumber,
      limit: limitNumber,
      totalUsers,
      totalPages: Math.ceil(totalUsers / limitNumber),
    },
    data: users,
  });
});

// PATCH /admin/users/:id/role
export const updateUserRole = asyncHandler(async (req, res, next) => {
  const { roles } = req.body;

  const allowedRoles = ["user", "admin", "super-admin"];

  if (!roles || !Array.isArray(roles) || roles.some((r) => !allowedRoles.includes(r))) {
    return next(new appError(req.t("user.invalidRolesProvided"), 400));
  }

  const user = await User.findByIdAndUpdate(
    req.params.id,
    { roles },
    { returnDocument: "after", runValidators: true }
  ).select("firstName lastName email roles");

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  res.status(200).json({
    success: true,
    message: req.t("user.roleUpdated"),
    data: user,
  });
});
// GET /admin/users/:id
export const getUser = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.params.id)
    .select("-password");

  if (!user) {
    return next(new appError("User not found", 404));
  }

  res.status(200).json({
    success: true,
    data: user,
  });
});

// PATCH /admin/users/:id/status
export const updateUserStatus = asyncHandler(async (req, res, next) => {
  const { status } = req.body;

  const allowedStatuses = ["active", "suspended", "banned"];

  if (!status || !allowedStatuses.includes(status)) {
    return next(new appError("Invalid status provided", 400));
  }

  const user = await User.findByIdAndUpdate(
    req.params.id,
    { status, updatedAt: new Date() },
    { returnDocument: "after", runValidators: true }
  ).select("-password");

  if (!user) {
    return next(new appError("User not found", 404));
  }

  res.status(200).json({
    success: true,
    message: "User status updated successfully",
    data: user,
  });
});

// DELETE /admin/users/:id
export const deleteUser = asyncHandler(async (req, res, next) => {
  const user = await User.findByIdAndDelete(req.params.id);

  if (!user) {
    return next(new appError("User not found", 404));
  }

  res.status(200).json({
    success: true,
    message: "User deleted successfully",
  });
});
// GET /admin/orders
export const getOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find()
    .populate("user", "firstName lastName email")
    .populate("restaurant", "name image")
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    count: orders.length,
    data: orders,
  });
});
// GET /admin/orders/:id
export const getOrder = asyncHandler(async (req, res, next) => {
  const order = await Order.findById(req.params.id)
    .populate("user", "firstName lastName email phoneNumbers")
    .populate("restaurant", "name image")
    .populate("items.product", "name image price");

  if (!order) {
    return next(new appError("Order not found", 404));
  }

  res.status(200).json({
    success: true,
    data: order,
  });
});
// PATCH /admin/orders/:id/status
export const updateOrderStatus = asyncHandler(async (req, res, next) => {
  const { orderStatus } = req.body;

  const allowed = [
    "New",
    "Preparing",
    "On Delivery",
    "Delivered",
    "Cancelled",
  ];

  if (!allowed.includes(orderStatus)) {
    return next(new appError("Invalid order status", 400));
  }

  const order = await Order.findById(req.params.id);

  if (!order) {
    return next(new appError("Order not found", 404));
  }

  order.orderStatus = orderStatus;

  order.timeline.push({
    status: orderStatus,
    time: new Date(),
  });

  await order.save();

  res.status(200).json({
    success: true,
    message: "Order status updated successfully",
    data: order,
  });
});
export const getProducts = asyncHandler(async (req, res) => {

  const products = await Product.find()
    .populate("restaurant", "name")
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    count: products.length,
    data: products,
  });

});
export const getProduct = asyncHandler(async (req, res, next) => {

  const product = await Product.findById(req.params.id)
    .populate("restaurant", "name");

  if (!product)
    return next(new appError("Product not found",404));
    
  res.status(200).json({
    success:true,
    data:product
  });

});
export const updateProduct = asyncHandler(async (req,res,next)=>{

const product=await Product.findByIdAndUpdate(

req.params.id,

req.body,

{

new:true,

runValidators:true

}

);

if(!product)

return next(new appError("Product not found",404));
await indexProductById(product._id);

res.status(200).json({

success:true,

message:"Product updated successfully",

data:product

});

});
export const deleteProduct=asyncHandler(async(req,res,next)=>{

const product=await Product.findByIdAndDelete(req.params.id);

if(!product)

return next(new appError("Product not found",404));
await removeProductFromAiIndex(product._id);

res.status(200).json({

success:true,

message:"Product deleted successfully"

});

});

// GET /admin/order-limit-requests
export const getOrderLimitRequests = asyncHandler(async (req, res) => {
  const requests = await OrderLimitRequest.find()
    .populate("restaurant", "name image location")
    .populate("user", "firstName lastName email")
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    count: requests.length,
    data: requests,
  });
});

// PATCH /admin/order-limit-requests/:id/review
export const reviewOrderLimitRequest = asyncHandler(async (req, res, next) => {
  const { status } = req.body;
  const validStatuses = ["accepted", "rejected"];

  if (!validStatuses.includes(status)) {
    return next(new appError("Invalid status. Must be 'accepted' or 'rejected'", 400));
  }

  const limitRequest = await OrderLimitRequest.findById(req.params.id);

  if (!limitRequest) {
    return next(new appError("Order limit request not found", 404));
  }

  if (limitRequest.status !== "pending") {
    return next(new appError(`Request has already been ${limitRequest.status}`, 400));
  }

  limitRequest.status = status;
  await limitRequest.save();

  if (status === "accepted") {
    const restaurant = await mongoose.model("Restaurant").findById(limitRequest.restaurant);
    if (restaurant) {
      restaurant.maxOrders = (restaurant.maxOrders || 0) + limitRequest.requestedIncrease;
      await restaurant.save();

      await indexRestaurantById(restaurant._id);

    }
  }

  res.status(200).json({
    success: true,
    message: `Order limit request ${status} successfully`,
    data: limitRequest
  });
});
