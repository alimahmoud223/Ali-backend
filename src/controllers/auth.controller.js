import asyncHandler from 'express-async-handler';
import { appError } from '../utils/appError.js';
import jwt from "jsonwebtoken";
import User from "../models/user.model.js";
import { generateToken } from "../services/auth.service.js";

export const refreshToken = asyncHandler(async (req, res, next) => {

    let { refreshToken } = req.body;

    if (!refreshToken)
        return next(new appError("Refresh token is required!", 400));

    const decoded = jwt.verify(
        refreshToken,
        process.env.REFRESH_JWT_SECRET
    );

    const user = await User.findById(decoded.id);

    if (!user)
        return next(new appError("User not found", 404));

    if (!user.isVerified)
        return next(new appError("Please verify your email first", 401));

    if (user.status !== "active")
        return next(new appError("This account is not active", 403));

    const token = generateToken(user);

  const {
  password,
  __v,
  googleId,
  updatedAt,
  ...safeUser
} = user._doc;

res.status(200).json({
  status: "success",
  accessToken: token,
  user: safeUser,
});

});
