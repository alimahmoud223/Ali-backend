import multer from "multer";
import cloudinary from "../config/cloudinary.js";
import { appError } from "../utils/appError.js";

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      callback(new appError("Only JPG, PNG, and WebP images are allowed", 400));
      return;
    }

    callback(null, true);
  },
});

const uploadBuffer = (file) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "smartbite",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(result);
      },
    );

    stream.end(file.buffer);
  });

const single = (fieldName) => (req, res, next) => {
  memoryUpload.single(fieldName)(req, res, async (error) => {
    if (error) {
      next(error);
      return;
    }

    if (!req.file) {
      next();
      return;
    }

    try {
      const uploaded = await uploadBuffer(req.file);
      req.file.path = uploaded.secure_url;
      req.file.filename = uploaded.public_id;
      req.file.cloudinary = uploaded;
      next();
    } catch (uploadError) {
      next(new appError(uploadError.message || "Image upload failed", 502));
    }
  });
};

export default { single };
