const asyncHandler = require("../utils/asyncHandler");
const authService = require("../services/authService");
const { successResponse } = require("../utils/responseFormatter");

const sendTokenResponse = (res, result, message, statusCode = 200) => {
  const { token, user } = result;

  const options = {
    expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax", 
  };

  res.status(statusCode).cookie("token", token, options).json({
    success: true,
    message,
    data: { user, token } // Restored token to body for cross-domain support
  });
};

const register = asyncHandler(async (req, res) => {
  const result = await authService.register(req.body);
  sendTokenResponse(res, result, "Registered successfully", 201);
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body);
  sendTokenResponse(res, result, "Logged in successfully");
});

const logout = asyncHandler(async (req, res) => {
  res.cookie('token', 'none', {
    expires: new Date(Date.now() + 10 * 1000),
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  });
  successResponse(res, {}, "Logged out successfully");
});

module.exports = { register, login, logout };
