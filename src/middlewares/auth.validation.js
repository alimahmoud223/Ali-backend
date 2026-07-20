import { appError } from "../utils/appError.js";

// Same lightweight, hand-rolled approach as restaurant.validation.js —
// consistent with the rest of the codebase's validation style.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// At least 8 chars, one letter, one number — enough to block the
// weakest passwords without being annoyingly strict.
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export const validateRegister = (req, res, next) => {
  const { firstName, lastName, email, password } = req.body;
  const errors = [];

  if (!firstName || typeof firstName !== "string" || !firstName.trim()) {
    errors.push("firstName is required");
  }
  if (!lastName || typeof lastName !== "string" || !lastName.trim()) {
    errors.push("lastName is required");
  }
  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email)) {
    errors.push("A valid email is required");
  }
  if (!password || typeof password !== "string" || !PASSWORD_REGEX.test(password)) {
    errors.push("Password must be at least 8 characters and include uppercase, lowercase, number and special character");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};

export const validateLogin = (req, res, next) => {
  const { email, password } = req.body;
  const errors = [];

  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email)) {
    errors.push("A valid email is required");
  }
  if (!password || typeof password !== "string") {
    errors.push("Password is required");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};

export const validateForgotPassword = (req, res, next) => {
  const { email } = req.body;
  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email)) {
    return next(new appError("A valid email is required", 400));
  }
  next();
};

export const validateResetPassword = (req, res, next) => {
  const { email, code, newPassword } = req.body;
  const errors = [];

  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email)) {
    errors.push("A valid email is required");
  }
  if (!code || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    errors.push("A valid 6-digit code is required");
  }
  if (!newPassword || typeof newPassword !== "string" || !PASSWORD_REGEX.test(newPassword)) {
    errors.push("New password must be at least 8 characters and include uppercase, lowercase, number and special character");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};

export const validateVerifyEmail = (req, res, next) => {
  const { email, code } = req.body;
  const errors = [];

  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email)) {
    errors.push("A valid email is required");
  }
  if (!code || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    errors.push("A valid 6-digit code is required");
  }

  if (errors.length) return next(new appError(errors.join(", "), 400));
  next();
};
