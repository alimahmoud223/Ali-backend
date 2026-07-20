import express from "express";
import passport from "passport";
import {
  generateToken,
  generateRefreshToken,
} from "../services/auth.service.js";
import { refreshToken } from "../controllers/auth.controller.js";
import {
  register,
  registerSeller,
  login,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  updateUser,
  logout,
  getMe,
} from "../controllers/user.controller.js";
import { auth } from "../middlewares/auth.middleware.js";
import {
  validateRegister,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
  validateVerifyEmail,
} from "../middlewares/auth.validation.js";

const router = express.Router();

const userAppUrl = (
  process.env.USER_APP_URL ||
  process.env.FRONTEND_URL ||
  "http://localhost:5173"
).replace(/\/$/, "");

router.post("/register", validateRegister, register);
router.post("/register-seller", validateRegister, registerSeller);
router.post("/login", validateLogin, login);
router.post("/verify-email", validateVerifyEmail, verifyEmail);
router.post("/resend-verification", validateForgotPassword, resendVerification);
router.post("/forgot-password", validateForgotPassword, forgotPassword);
router.post("/reset-password", validateResetPassword, resetPassword);
router.post("/refresh-token", refreshToken);
router.put("/update-user", auth, updateUser);
router.get("/me", auth, getMe);
router.delete("/logout", auth, logout);

router.get(
  "/google",
  passport.authenticate("google", {
    scope: ["profile", "email"],
  }),
);

router.get(
  "/google/callback",
  passport.authenticate("google", {
    session: false,
    failureRedirect: `${userAppUrl}/login?error=auth_failed`,
  }),
  async (req, res) => {
    const accessToken = generateToken(req.user);
    const refreshTokenValue = generateRefreshToken(req.user);
    const callbackUrl = new URL("/auth/callback", userAppUrl);
    callbackUrl.searchParams.set("accessToken", accessToken);
    callbackUrl.searchParams.set("refreshToken", refreshTokenValue);
    callbackUrl.searchParams.set(
      "user",
      JSON.stringify({
          _id: req.user._id,
          firstName: req.user.firstName,
          lastName: req.user.lastName,
          email: req.user.email,
          roles: req.user.roles,
          img: req.user.img,
        }),
    );
    res.redirect(callbackUrl.toString());
  },
);

export default router;
