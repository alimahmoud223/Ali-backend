import { appError } from "../utils/appError.js";

// Same lightweight, hand-rolled validation style used across the app
// (see restaurant.validation.js) — kept consistent rather than
// introducing a schema-validation library for one more module.

export const validateCreateProduct = (req, res, next) => {
  const { name, price, category, stock } = req.body;
  const errors = [];

  if (!name || typeof name !== "string" || !name.trim()) {
    errors.push("name is required");
  }
  if (price === undefined || price === "" || isNaN(Number(price)) || Number(price) < 0) {
    errors.push("price is required and must be a non-negative number");
  }
  if (!category || typeof category !== "string" || !category.trim()) {
    errors.push("category is required");
  }
  if (stock !== undefined && stock !== "" && (isNaN(Number(stock)) || Number(stock) < 0)) {
    errors.push("stock must be a non-negative number");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};

export const validateUpdateProduct = (req, res, next) => {
  const { name, price, category, stock } = req.body;
  const errors = [];

  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    errors.push("name must be a non-empty string");
  }
  if (price !== undefined && price !== "" && (isNaN(Number(price)) || Number(price) < 0)) {
    errors.push("price must be a non-negative number");
  }
  if (category !== undefined && (typeof category !== "string" || !category.trim())) {
    errors.push("category must be a non-empty string");
  }
  if (stock !== undefined && stock !== "" && (isNaN(Number(stock)) || Number(stock) < 0)) {
    errors.push("stock must be a non-negative number");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};
