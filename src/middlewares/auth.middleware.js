import jwt from "jsonwebtoken";
import User from "../models/user.model.js";
import { appError } from "../utils/appError.js";
export const auth = async (req, res, next) => {
  try {
    let { authorization } = req.headers;

    if (!authorization) {
      return res.status(401).json({
        status: "fail",
        message: req.t("auth.noToken"),
      });
    }
    const token = authorization.startsWith("Bearer ")
      ? authorization.split(" ")[1]
      : authorization;

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({
        status: "fail",
        message: req.t("auth.unauthorized"),
      });
    }

    if (!user.isVerified) {
      return res.status(401).json({
        status: "fail",
        message: req.t("auth.verifyEmailFirst"),
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        status: "fail",
        message: "This account is not active",
      });
    }

    req.roles = user.roles;

    req.user = {
      id: user._id.toString(),
      email: user.email,
      roles: user.roles,
      firstName: user.firstName,
      lastName: user.lastName,
      addresses: user.addresses,
      phoneNumbers: user.phoneNumbers,
    };

    next();
  } catch (error) {
    const message =
      error.name === "TokenExpiredError"
        ? req.t("common.tokenExpired")
        : req.t("common.invalidToken");

    return res.status(401).json({
      status: "fail",
      message,
    });
  }
};

// زي auth العادي بس متسامح: لو مفيش توكن أو التوكن غلط، بيكمل من غير
// ما يرجع 401 ويسيب req.user فاضي (للـ public routes زي منيو المطعم
// اللي ممكن كمان يتنادى عليها من داشبورد المطعم وهي مسجلة دخول، عشان
// نقدر نعرف نفلتر بمطعم صاحب الحساب لو كان فيه توكن صحيح).
export const optionalAuth = async (req, res, next) => {
  try {
    const { authorization } = req.headers;
    if (!authorization) return next();

    const token = authorization.startsWith("Bearer ")
      ? authorization.split(" ")[1]
      : authorization;

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (user && user.isVerified && user.status === "active") {
      req.roles = user.roles;
      req.user = {
        id: user._id.toString(),
        email: user.email,
        roles: user.roles,
        firstName: user.firstName,
        lastName: user.lastName,
        addresses: user.addresses,
        phoneNumbers: user.phoneNumbers,
      };
    }
  } catch (error) {
    // توكن غلط/منتهي في الـ context ده مش مانع، سيبها تعدي كـ guest
  }
  next();
};
