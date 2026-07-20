import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import { appError } from "../utils/appError.js";
import {
  generateRefreshToken,
  generateToken,
} from "../services/auth.service.js";
import User from "../models/user.model.js";
import Restaurant from "../models/restaurant.model.js";
import crypto from "crypto";
import { sendEmail } from "../services/email.service.js";

export const login = asyncHandler(async (req, res, next) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select("+password");

  if (!user) return next(new appError(req.t("auth.invalidCredentials"), 400));

  const isPassword = await user.comparePassword(password);

  if (!isPassword) return next(new appError(req.t("auth.invalidCredentials"), 400));
  if (!user.isVerified) {
    return next(new appError(req.t("auth.verifyEmailFirst"), 401));
  }

  if (user.status !== "active") {
    return next(new appError(req.t("auth.accountInactive"), 403));
  }

  const accessToken = generateToken(user);

  const refreshToken = generateRefreshToken(user);

  const {
    password: userPassword,
    __v,
    googleId,
    updatedAt,
    verificationCode,
    passwordResetCode,
    passwordResetExpires,
    ...safeUser
  } = user._doc;

  res.status(200).json({
    status: "success",
    message: req.t("auth.loggedIn"),
    accessToken,
    refreshToken,
    user: safeUser,
  });
});

export const forgotPassword = asyncHandler(async (req, res, next) => {
  const { email } = req.body;

  const user = await User.findOne({
    email: email.trim().toLowerCase(),
  });

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  const resetCode = Math.floor(100000 + Math.random() * 900000).toString();

  user.passwordResetCode = crypto
    .createHash("sha256")
    .update(resetCode)
    .digest("hex");

  user.passwordResetExpires = Date.now() + 10 * 60 * 1000;

  await user.save();

  await sendEmail({
    to: user.email,
    subject: "Password Reset Code",
    html: `
            <h2>Your Reset Code</h2>
            <p>${resetCode}</p>
        `,
  });

  res.status(200).json({
    status: "success",
    message: req.t("auth.resetCodeSent"),
  });
});

export const resetPassword = asyncHandler(async (req, res, next) => {
  const { email, code, newPassword } = req.body;

  const hashedCode = crypto.createHash("sha256").update(code).digest("hex");

  const user = await User.findOne({
    email: email.trim().toLowerCase(),
    passwordResetCode: hashedCode,
    passwordResetExpires: { $gt: Date.now() },
  });

  if (!user) {
    return next(new appError(req.t("auth.invalidResetCode"), 400));
  }

  user.password = newPassword;
  user.passwordResetCode = undefined;
  user.passwordResetExpires = undefined;

  await user.save();

  res.status(200).json({
    status: "success",
    message: req.t("auth.passwordReset"),
  });
});

async function sendVerificationEmail(user, verificationCode) {
  try {
    await sendEmail({
      to: user.email,
      subject: "Verify Your Email",
      html: `
        <div style="font-family:Arial;padding:20px">
          <h1 style="color:#16a34a">SmartBite</h1>
          <p>Your verification code is:</p>
          <div style="background:#f3f4f6;padding:15px;font-size:28px;font-weight:bold;letter-spacing:5px;width:fit-content;border-radius:10px">
            ${verificationCode}
          </div>
          <p style="margin-top:20px">This code will expire in 10 minutes.</p>
        </div>
      `,
    });
    return true;
  } catch (error) {
    console.error("Verification email failed:", error.message);
    return false;
  }
}

export const register = asyncHandler(async (req, res, next) => {
  const { firstName, lastName, email, password, img, phoneNumbers } = req.body;

  if (!email) {
    return next(new appError("Email is required", 400));
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });

  if (existingUser) {
    return next(new appError(req.t("user.alreadyExists"), 400));
  }

  const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
  const user = await User.create({
    firstName,
    lastName,
    email: normalizedEmail,
    password,
    img: img?.trim() || process.env.DEFAULT_IMAGE_URL,
    phoneNumbers: phoneNumbers || [],
    roles: ["user"],
    verificationCode: crypto
      .createHash("sha256")
      .update(verificationCode)
      .digest("hex"),
    verificationCodeExpires: Date.now() + 10 * 60 * 1000,
  });

  const verificationEmailSent = await sendVerificationEmail(user, verificationCode);
  const accessToken = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  res.status(201).json({
    status: "success",
    message: req.t("auth.userRegistered"),
    accountType: "customer",
    verificationEmailSent,
    accessToken,
    refreshToken,
    user,
  });
});

export const registerSeller = asyncHandler(async (req, res, next) => {
  const {
    firstName,
    lastName,
    email,
    password,
    img,
    phoneNumbers,
    addresses,
    restaurant,
  } = req.body;

  if (!email) {
    return next(new appError("Email is required", 400));
  }
  if (!restaurant) {
    return next(new appError("Restaurant data is required", 400));
  }
  if (!restaurant.name?.en?.trim() || !restaurant.name?.ar?.trim()) {
    return next(new appError("Restaurant name is required", 400));
  }
  if (!restaurant.image?.trim()) {
    return next(new appError("Restaurant image is required", 400));
  }
  if (!restaurant.description?.en?.trim() || !restaurant.description?.ar?.trim()) {
    return next(new appError("Restaurant description is required", 400));
  }
  if (!restaurant.location?.en?.trim() || !restaurant.location?.ar?.trim()) {
    return next(new appError("Restaurant location is required", 400));
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });

  if (existingUser) {
    return next(new appError(req.t("user.alreadyExists"), 400));
  }

  const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
  const session = await mongoose.startSession();
  let user;
  let createdRestaurant;

  try {
    await session.withTransaction(async () => {
      [user] = await User.create(
        [
          {
            firstName,
            lastName,
            email: normalizedEmail,
            password,
            img: img?.trim() || process.env.DEFAULT_IMAGE_URL,
            phoneNumbers: phoneNumbers || [],
            addresses: addresses || [],
            roles: ["seller"],
            verificationCode: crypto
              .createHash("sha256")
              .update(verificationCode)
              .digest("hex"),
            verificationCodeExpires: Date.now() + 10 * 60 * 1000,
          },
        ],
        { session },
      );

      [createdRestaurant] = await Restaurant.create(
        [
          {
            name: {
              en: restaurant.name.en.trim(),
              ar: restaurant.name.ar.trim(),
            },
            image: restaurant.image.trim(),
            description: {
              en: restaurant.description.en.trim(),
              ar: restaurant.description.ar.trim(),
            },
            location: {
              en: restaurant.location.en.trim(),
              ar: restaurant.location.ar.trim(),
            },
            deliveryTime: restaurant.deliveryTime?.trim() || "30-40 min",
            ...(Array.isArray(restaurant.workingHours)
              ? { workingHours: restaurant.workingHours }
              : {}),
            owner: user._id,
            status: "active",
          },
        ],
        { session },
      );
    });
  } finally {
    await session.endSession();
  }

  const verificationEmailSent = await sendVerificationEmail(user, verificationCode);
  const accessToken = generateToken(user);
  const refreshToken = generateRefreshToken(user);

  res.status(201).json({
    status: "success",
    message: req.t("auth.userRegistered"),
    accountType: "seller",
    verificationEmailSent,
    accessToken,
    refreshToken,
    user,
    restaurant: createdRestaurant,
  });
});

export const verifyEmail = asyncHandler(async (req, res, next) => {
  const { email, code } = req.body;

  const hashedCode = crypto.createHash("sha256").update(code).digest("hex");

  const user = await User.findOne({
    email: email.trim().toLowerCase(),
    verificationCode: hashedCode,
    verificationCodeExpires: { $gt: Date.now() },
  });

  if (!user) {
    return next(new appError(req.t("auth.invalidVerificationCode"), 400));
  }

  if (user.isVerified) {
    return next(new appError(req.t("auth.emailAlreadyVerified"), 400));
  }

  user.isVerified = true;
  user.verificationCode = undefined;
  user.verificationCodeExpires = undefined;

  await user.save();

  res.status(200).json({
    status: "success",
    message: req.t("auth.emailVerified"),
  });
});

export const resendVerification = asyncHandler(async (req, res, next) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.trim().toLowerCase() });

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  if (user.isVerified) {
    return next(new appError(req.t("auth.emailAlreadyVerified"), 400));
  }

  const verificationCode = Math.floor(
    100000 + Math.random() * 900000,
  ).toString();

  user.verificationCode = crypto
    .createHash("sha256")
    .update(verificationCode)
    .digest("hex");
  user.verificationCodeExpires = Date.now() + 10 * 60 * 1000;
  await user.save();

  await sendEmail({
    to: user.email,
    subject: "Verify Your Email",
    html: `<div style="font-family:Arial;padding:20px"><h1 style="color:#16a34a">SmartBite</h1><p>Your verification code is:</p><div style="background:#f3f4f6;padding:15px;font-size:28px;font-weight:bold;letter-spacing:5px;width:fit-content;border-radius:10px">${verificationCode}</div><p style="margin-top:20px">This code will expire in 10 minutes.</p></div>`,
  });

  res.status(200).json({
    status: "success",
    message: req.t("auth.verificationCodeSent"),
  });
});

export const getUsers = asyncHandler(async (req, res, next) => {
  const { role, page = 1, limit = 50 } = req.query;

  const allowedRoles = ["user", "seller", "admin", "super-admin"];

  if (role && !allowedRoles.includes(role)) {
    return next(new appError(req.t("user.invalidRole"), 400));
  }

  const pageNumber = Math.max(Number(page), 1);
  const limitNumber = Math.min(Math.max(Number(limit), 1), 50);
  const skip = (pageNumber - 1) * limitNumber;

  const filter = {};
  if (role) {
    filter.roles = role;
  }

  const totalUsers = await User.countDocuments(filter);

  const users = await User.find(filter)
    .select("firstName lastName email img roles status")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limitNumber);

  const formattedUsers = users.map((user) => ({
    id: user._id,
    name: `${user.firstName} ${user.lastName}`,
    email: user.email,
    img: user.img,
    roles: user.roles,
    status: user.status,
  }));

  res.status(200).json({
    status: "success",
    results: formattedUsers.length,
    pagination: {
      currentPage: pageNumber,
      limit: limitNumber,
      totalUsers,
      totalPages: Math.ceil(totalUsers / limitNumber),
    },
    data: formattedUsers,
  });
});

export const getUserById = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { role } = req.query;

  const allowedRoles = ["user", "seller", "admin", "super-admin"];

  if (role && !allowedRoles.includes(role)) {
    return next(new appError(req.t("user.invalidRole"), 400));
  }

  const filter = { _id: id };

  if (role) {
    filter.roles = role;
  }

  const user = await User.findOne(filter).select(
    "firstName lastName email img roles status phoneNumbers addresses provider isVerified createdAt",
  );

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  res.status(200).json({
    status: "success",
    data: {
      id: user._id,
      name: `${user.firstName} ${user.lastName}`,
      email: user.email,
      img: user.img,
      roles: user.roles,
      status: user.status,
      phoneNumbers: user.phoneNumbers,
      addresses: user.addresses,
      provider: user.provider,
      isVerified: user.isVerified,
      createdAt: user.createdAt,
    },
  });
});

export const updateUser = asyncHandler(async (req, res, next) => {
  const { firstName, lastName, img, phoneNumbers, addresses, preferences } =
    req.body;

  const user = await User.findById(req.user._id || req.user.id);

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  if (firstName !== undefined) {
    user.firstName = firstName.trim();
  }

  if (lastName !== undefined) {
    user.lastName = lastName.trim();
  }

  if (phoneNumbers !== undefined) {
    user.phoneNumbers = phoneNumbers;
  }

  if (addresses !== undefined && Array.isArray(addresses)) {
    user.addresses = addresses;
  }

  if (img?.trim()) {
    user.img = img.trim();
  }

  if (preferences && typeof preferences === "object") {
    const currentPreferences = user.preferences?.toObject
      ? user.preferences.toObject()
      : user.preferences || {};

    user.preferences = {
      ...currentPreferences,
      ...preferences,
      aiAssistant: {
        ...(currentPreferences.aiAssistant || {}),
        ...(preferences.aiAssistant || {}),
      },
    };
  }

  await user.save();

  res.status(200).json({
    status: "success",
    message: req.t("user.updated"),
    data: {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      img: user.img,
      roles: user.roles,
      phoneNumbers: user.phoneNumbers,
      addresses: user.addresses,
      preferences: user.preferences,
    },
  });
});

export const getMe = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user.id).select(
    "-password -verificationCode -verificationCodeExpires -passwordResetCode -passwordResetExpires -googleId -__v",
  );

  if (!user) {
    return next(new appError(req.t("user.notFound"), 404));
  }

  res.status(200).json({
    status: "success",
    data: user,
  });
});

export const logout = asyncHandler(async (req, res) => {
  res.status(200).json({
    status: "success",
    message: req.t("auth.loggedOut"),
  });
});
