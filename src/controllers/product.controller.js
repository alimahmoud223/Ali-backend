import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Restaurant from "../models/restaurant.model.js";
import { appError } from "../utils/appError.js";
import {
  getRequestLanguage,
  localizedValue,
  localizeList,
  localizeObject,
  localizedSearchFilter,
  shouldLocalizeResponse,
} from "../utils/localize.js";
import { normalizeLocalizedBody } from "../utils/normalizeLocalized.js";
import {
  safeIndexProductById as indexProductById,
  safeRemoveProductFromAiIndex as removeProductFromAiIndex,
} from "../ai/indexing/ragIndexing.service.js";

const productLocalizedFields = ["name", "description", "category", "allergens"];

// Helper: seller/admin/super-admin dashboard flow doesn't send a
// restaurant id explicitly — derive it from the restaurant they own.
async function getOwnedRestaurantOrFail(userId, roles, next) {
  const restaurant = await Restaurant.findOne({ owner: userId });
  if (!restaurant) {
    const isAdmin = roles?.includes("admin") || roles?.includes("super-admin");
    const msg = isAdmin
      ? "No restaurant is linked to your admin account. Please link a restaurant first."
      : "No restaurant profile found for this account";
    next(new appError(msg, 404));
    return null;
  }
  return restaurant;
}

// 1. Get all products (مدمج بها السيرش المتقدم والفلترة بالمطعم والـ Pagination)
export const getProducts = asyncHandler(async (req, res, next) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 10, 100);
  const skip = (page - 1) * limit;

  let filter = {};

  // SEARCH (بالاسم أو الوصف أو المكونات)
  if (req.query.search) {
    filter.$or = [
      ...localizedSearchFilter("name", req.query.search).$or,
      ...localizedSearchFilter("description", req.query.search).$or,
      { "ingredients.en": { $regex: req.query.search, $options: "i" } },
      { "ingredients.ar": { $regex: req.query.search, $options: "i" } },
    ];
  }

  // FILTER BY CATEGORY
  if (req.query.category) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { category: req.query.category },
          { "category.en": req.query.category },
          { "category.ar": req.query.category },
        ],
      },
    ];
  }

  // FILTER BY RESTAURANT
  //
  // ده الراوت الوحيد اللي بيرجع منتجات (public menu browsing من غير
  // تسجيل دخول، وكمان داشبورد المطعم وهي مسجلة دخول). عشان كده منقدرش
  // نسيب الـ scope بالكامل لـ query.restaurant الجاي من الفرونت:
  // لو مبعتوش، أو بعتوا id غلط/فاضي من localStorage، كانت النتيجة إن
  // الفلتر بيفضل {} ويرجع منتجات كل المطاعم مع بعض في الداشبورد.
  //
  // القاعدة بقت:
  // - seller أو admin (مش super-admin): دول أدوار "صاحب مطعم" (زي باقي
  //   الـ endpoints التانية في الملف ده create/update/delete)، فمطعمه
  //   الحقيقي هو الحقيقة الوحيدة؛ بنستخدمه دايمًا ومنسمحش لأي
  //   query.restaurant إنه يغيرها (حتى لو حد لعب في localStorage وبعت
  //   id مطعم تاني).
  // - super-admin بس: يقدر يحدد أي مطعم عن طريق query.restaurant
  //   (زي ما كان)، أو يسيبها فاضية عشان يشوف كل المطاعم.
  // - زائر من غير تسجيل دخول (المنيو العامة): لازم يبعت query.restaurant
  //   صريح، زي القديم بالظبط.
  const isSuperAdmin = req.user?.roles?.includes("super-admin");
  const isRestaurantOwner = req.user?.roles?.some((role) =>
    ["seller", "admin"].includes(role),
  );

  if (req.user && !isSuperAdmin && isRestaurantOwner) {
    const ownedRestaurant = await getOwnedRestaurantOrFail(
      req.user.id,
      req.user.roles,
      next,
    );
    if (!ownedRestaurant) return;
    filter.restaurant = ownedRestaurant._id;
  } else if (req.query.restaurant) {
    // لو القيمة مش ObjectId صحيح (مثلاً id قديم/فاسد جاي من الفرونت)،
    // متكسرش الـ query بـ CastError (اللي بترجع "Invalid id" غامضة)؛
    // بدل كده رجّع نتيجة فاضية بشكل واضح، لإن معناها إن مفيش مطعم
    // بالـ id ده أصلاً.
    if (!mongoose.Types.ObjectId.isValid(req.query.restaurant)) {
      return res.status(200).json({
        success: true,
        currentPage: page,
        totalPages: 0,
        totalProducts: 0,
        results: 0,
        data: [],
      });
    }
    filter.restaurant = req.query.restaurant;
  }

  // FILTER BY AVAILABILITY
  if (req.query.available !== undefined) {
    filter.isAvailable = req.query.available === "true";
  }

  // SORTING
  // "_id: 1" tie-breaker keeps page ordering stable when two products
  // share the same sort value (e.g. same createdAt/price) — without it,
  // pagination can show duplicates or skip items across pages.
  const language = getRequestLanguage(req);
  let sortOption = { createdAt: -1, _id: 1 }; // الافتراضي الأحدث أولاً

  if (req.query.sort === "price_asc" || req.query.sort === "price") {
    sortOption = { price: 1, _id: 1 };
  } else if (req.query.sort === "price_desc" || req.query.sort === "-price") {
    sortOption = { price: -1, _id: 1 };
  } else if (req.query.sort === "name") {
    sortOption = { [`name.${language}`]: 1, _id: 1 };
  } else if (req.query.sort === "displayOrder") {
    sortOption = { displayOrder: 1, _id: 1 };
  }

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate("restaurant")
      .sort(sortOption)
      .skip(skip)
      .limit(limit),
    Product.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    currentPage: page,
    totalPages: Math.ceil(total / limit),
    totalProducts: total,
    results: products.length,
    data: shouldLocalizeResponse(req)
      ? localizeList(products, getRequestLanguage(req))
      : products,
  });
});

// 2. Create Product (مدمج بها رفع الصورة والتحقق من ملكية المطعم والصلاحيات)
export const createProduct = asyncHandler(async (req, res, next) => {
  const isSuperAdmin = req.user.roles && req.user.roles.includes("super-admin");

  // Dashboard flow: seller/admin don't send a restaurant id in the body
  // — it's derived from the restaurant profile they own. Super-admin
  // can still target any restaurant explicitly via req.body.restaurant.
  let restaurantId = req.body.restaurant;

  if (!restaurantId && !isSuperAdmin) {
    const ownedRestaurant = await getOwnedRestaurantOrFail(
      req.user.id,
      req.user.roles,
      next,
    );
    if (!ownedRestaurant) return;
    restaurantId = ownedRestaurant._id;
  }

  if (!restaurantId) {
    return next(new appError(req.t("restaurant.required"), 400));
  }

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    return next(new appError(req.t("restaurant.notFound"), 404));
  }

  // التحقق من الصلاحيات (super-admin أو صاحب المطعم فقط)
  if (!isSuperAdmin && restaurant.owner.toString() !== req.user.id) {
    return next(new appError(req.t("restaurant.addProductsOwnOnly"), 403));
  }

  // "image" arrives either as an uploaded file (multer + Cloudinary —
  // dashboard's normal flow) or, rarely, as a plain image URL string
  // in the body. The uploaded file always wins when present.
  const image = req.file ? req.file.path : req.body.image;

  const productData = normalizeLocalizedBody(
    { ...req.body, restaurant: restaurant._id, image },
    productLocalizedFields,
  );

  const product = await Product.create(productData);

  await indexProductById(product._id);

  res.status(201).json({
    success: true,
    message: req.t("product.created"),
    data: shouldLocalizeResponse(req)
      ? localizeObject(product, getRequestLanguage(req))
      : product,
  });
});

// 3. Get a single product by ID (مع الـ Populate للمطعم)
export const getProduct = asyncHandler(async (req, res, next) => {
  const product = await Product.findById(req.params.id).populate("restaurant");

  if (!product) {
    return next(new appError(req.t("product.notFound"), 404));
  }

  res.status(200).json({
    success: true,
    data: shouldLocalizeResponse(req)
      ? localizeObject(product, getRequestLanguage(req))
      : product,
  });
});

// 4. Update a product by ID (مدمج بها رفع الصورة الجديدة والتحقق من الصلاحيات)
export const updateProduct = asyncHandler(async (req, res, next) => {
  const product = await Product.findById(req.params.id);

  if (!product) {
    return next(new appError(req.t("product.notFound"), 404));
  }

  // التحقق من الصلاحيات للتعديل
  const isSuperAdmin = req.user.roles && req.user.roles.includes("super-admin");
  if (!isSuperAdmin) {
    const restaurant = await Restaurant.findById(product.restaurant);
    if (!restaurant || restaurant.owner.toString() !== req.user.id) {
      return next(new appError(req.t("restaurant.editProductsOwnOnly"), 403));
    }
  }

  // New image uploaded via the dashboard → overwrite with the fresh
  // Cloudinary URL. No file sent → keep whatever the body provides
  // (or leave the existing image untouched if the body omits it too).
  const bodyWithImage = req.file
    ? { ...req.body, image: req.file.path }
    : req.body;

  const productData = normalizeLocalizedBody(
    bodyWithImage,
    productLocalizedFields,
    product,
  );

  const updatedProduct = await Product.findByIdAndUpdate(
    req.params.id,
    productData,
    {
      returnDocument: "after",
      runValidators: true,
    },
  );

  await indexProductById(updatedProduct._id);

  res.status(200).json({
    success: true,
    data: shouldLocalizeResponse(req)
      ? localizeObject(updatedProduct, getRequestLanguage(req))
      : updatedProduct,
  });
});

// 5. Delete a product by ID (مع التحقق من الصلاحيات)
export const deleteProduct = asyncHandler(async (req, res, next) => {
  const product = await Product.findById(req.params.id);

  if (!product) {
    return next(new appError(req.t("product.notFound"), 404));
  }

  // التحقق من الصلاحيات للحذف
  const isSuperAdmin = req.user.roles && req.user.roles.includes("super-admin");
  if (!isSuperAdmin) {
    const restaurant = await Restaurant.findById(product.restaurant);
    if (!restaurant || restaurant.owner.toString() !== req.user.id) {
      return next(new appError(req.t("restaurant.deleteProductsOwnOnly"), 403));
    }
  }

  await Product.findByIdAndDelete(req.params.id);

  await removeProductFromAiIndex(product._id);

  res.status(200).json({
    success: true,
    message: req.t("product.deleted"),
  });
});

// 6. Toggle Product Availability
export const toggleProductAvailability = asyncHandler(
  async (req, res, next) => {
    const product = await Product.findById(req.params.id);
    if (!product) return next(new appError(req.t("product.notFound"), 404));

    // التحقق من الصلاحيات (كانت ناقصة في النسخة القديمة — أي حد مسجل
    // دخول كان يقدر يبدّل توفر أي منتج لأي مطعم غيره)
    const isSuperAdmin =
      req.user.roles && req.user.roles.includes("super-admin");
    if (!isSuperAdmin) {
      const restaurant = await Restaurant.findById(product.restaurant);
      if (!restaurant || restaurant.owner.toString() !== req.user.id) {
        return next(new appError(req.t("restaurant.editProductsOwnOnly"), 403));
      }
    }

    product.isAvailable = !product.isAvailable;
    await product.save();

    // الفهرسة عند الـ AI (embedding + Pinecone) بتنادي سيرفس خارجي ممكن
    // ياخد لحد 60 ثانية (شوف itiClient timeout)، فمنستناهاش قبل الرد
    // على المستخدم — ده كان بيسبب تعليق الطلب وإحساس إن التوجل "مش
    // بيتغير إلا بعد reload"، رغم إن التغيير كان بيتحفظ في الداتابيز
    // فورًا. بنسيبها تشتغل في الخلفية وهي أصلاً safe (بترجع null لو
    // فشلت من جوه runAiIndexingSafely ومبتعملش throw).
    indexProductById(product._id);

    res.status(200).json({
      success: true,
      message: req.t("product.availabilitySet", {
        available: product.isAvailable,
      }),
      data: shouldLocalizeResponse(req)
        ? localizeObject(product, getRequestLanguage(req))
        : product,
    });
  },
);

// 7. Bulk Category Discount
export const applyCategoryDiscount = asyncHandler(async (req, res, next) => {
  const { category, percentage } = req.body;
  if (!category || percentage === undefined) {
    return next(new appError(req.t("product.categoryPercentageRequired"), 400));
  }

  if (percentage < 0 || percentage > 100) {
    return next(new appError(req.t("product.invalidDiscountPercentage"), 400));
  }

  const isSuperAdmin = req.user.roles?.includes("super-admin");
  let restaurantFilter = {};

  if (!isSuperAdmin) {
    const ownedRestaurant = await getOwnedRestaurantOrFail(
      req.user.id,
      req.user.roles,
      next,
    );
    if (!ownedRestaurant) return;
    restaurantFilter = { restaurant: ownedRestaurant._id };
  }

  const filter = {
    ...restaurantFilter,
    $or: [{ "category.en": category }, { "category.ar": category }],
  };

  await Product.updateMany(filter, {
    $set: {
      "discount.percentage": percentage,
      "discount.isActive": percentage > 0,
    },
  });

  const updatedProducts = await Product.find(filter).select("_id");
  await Promise.all(
    updatedProducts.map((product) => indexProductById(product._id)),
  );

  res.status(200).json({
    success: true,
    message: req.t("product.discountApplied", {
      percentage,
      category: localizedValue(category, getRequestLanguage(req)),
    }),
  });
});

// 8. Reorder Products
export const reorderProducts = asyncHandler(async (req, res, next) => {
  const { orders } = req.body;

  if (!orders || !Array.isArray(orders) || orders.length === 0) {
    return next(new appError(req.t("product.ordersArrayRequired"), 400));
  }

  const productIds = [...new Set(orders.map((item) => String(item.id || "")))];
  if (productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    return next(new appError(req.t("product.notFound"), 404));
  }

  const isSuperAdmin = req.user.roles?.includes("super-admin");
  let restaurantId = null;

  if (!isSuperAdmin) {
    const ownedRestaurant = await getOwnedRestaurantOrFail(
      req.user.id,
      req.user.roles,
      next,
    );
    if (!ownedRestaurant) return;
    restaurantId = ownedRestaurant._id;
  }

  const ownershipFilter = {
    _id: { $in: productIds },
    ...(restaurantId ? { restaurant: restaurantId } : {}),
  };
  const allowedCount = await Product.countDocuments(ownershipFilter);

  if (allowedCount !== productIds.length) {
    return next(new appError(req.t("restaurant.editProductsOwnOnly"), 403));
  }

  const bulkOps = orders.map((item) => ({
    updateOne: {
      filter: {
        _id: item.id,
        ...(restaurantId ? { restaurant: restaurantId } : {}),
      },
      update: { $set: { displayOrder: item.order } },
    },
  }));

  await Product.bulkWrite(bulkOps);

  res.status(200).json({
    success: true,
    message: req.t("product.reordered"),
  });
});

// 9. Dashboard / Summary
export const getProductsSummary = asyncHandler(async (req, res, next) => {
  const isSuperAdmin = req.user.roles?.includes("super-admin");
  let filter = {};

  if (!isSuperAdmin) {
    const ownedRestaurant = await getOwnedRestaurantOrFail(
      req.user.id,
      req.user.roles,
      next,
    );
    if (!ownedRestaurant) return;
    filter = { restaurant: ownedRestaurant._id };
  }

  const categoryPipeline = [
    ...(Object.keys(filter).length ? [{ $match: filter }] : []),
    { $group: { _id: "$category", count: { $sum: 1 } } },
  ];

  const [totalProducts, availableProducts, discountedProducts, categoryStats] =
    await Promise.all([
      Product.countDocuments(filter),
      Product.countDocuments({ ...filter, isAvailable: true }),
      Product.countDocuments({ ...filter, "discount.isActive": true }),
      Product.aggregate(categoryPipeline),
    ]);

  const language = getRequestLanguage(req);

  res.status(200).json({
    success: true,
    summary: {
      totalProducts,
      availableProducts,
      unavailableProducts: totalProducts - availableProducts,
      discountedProducts,
      categoryStats: categoryStats.map((category) => ({
        ...category,
        _id: localizedValue(category._id, language),
      })),
    },
  });
});
