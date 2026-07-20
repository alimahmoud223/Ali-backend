import { Router } from "express";
import { auth, optionalAuth } from "../middlewares/auth.middleware.js";
import { allowTo } from "../middlewares/role.middleware.js";
import upload from "../middlewares/upload.middlewares.js";
import {
  validateCreateProduct,
  validateUpdateProduct,
} from "../middlewares/product.validation.js";
import { parseMultipartFields } from "../middlewares/parseMultipartFields.middleware.js";

import {
  getProducts,
  createProduct,
  getProduct,
  updateProduct,
  deleteProduct,
  toggleProductAvailability,
  applyCategoryDiscount,
  reorderProducts,
  getProductsSummary,
} from "../controllers/product.controller.js";

const router = Router();

/* ── Admin / Super-admin — platform-wide operations ── */
router.get(
  "/summary",
  auth,
  allowTo("seller", "admin", "super-admin"),
  getProductsSummary,
);
router.patch(
  "/bulk-discount",
  auth,
  allowTo("seller", "admin", "super-admin"),
  applyCategoryDiscount,
);

/* ── Collection ──
   "image" upload.single(...) reads the file sent by the dashboard's
   FormData (field name "image"), uploads it to Cloudinary, and attaches
   the resulting secure URL on req.file.path for the controller to use.
   Validation runs *after* multer so req.body's text fields are already
   parsed (multipart bodies aren't populated until multer runs). */
router
  .route("/")
  .get(optionalAuth, getProducts)
  .post(
    auth,
    allowTo("seller", "admin", "super-admin"),
    upload.single("image"),
    parseMultipartFields(["ingredients", "sizes", "addons", "allergens"]),
    validateCreateProduct,
    createProduct,
  );

/* ── Reorder (seller or admin) ── */
router.put(
  "/reorder",
  auth,
  allowTo("seller", "admin", "super-admin"),
  reorderProducts,
);

/* ── Single product ── */
router
  .route("/:id")
  .get(getProduct)
  .put(
    auth,
    allowTo("seller", "admin", "super-admin"),
    upload.single("image"),
    parseMultipartFields(["ingredients", "sizes", "addons", "allergens"]),
    validateUpdateProduct,
    updateProduct,
  )
  .delete(auth, allowTo("seller", "admin", "super-admin"), deleteProduct);

router.patch(
  "/:id/toggle-availability",
  auth,
  allowTo("seller", "admin", "super-admin"),
  toggleProductAvailability,
);

export default router;
