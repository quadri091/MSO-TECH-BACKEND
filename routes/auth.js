const express = require("express");
const c = require("../controllers/auth");
const social = require("../controllers/social");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");
const { authLimiter, emailLimiter } = require("../middleware/limits");

const router = express.Router();

// Customers
router.post("/signup", authLimiter, emailLimiter, c.signup);
router.post("/verify-otp", authLimiter, c.verifyOtp);
router.post("/resend-otp", emailLimiter, c.resendOtp);

// Customers (password)
router.post("/login", authLimiter, c.login);

// Customers only
router.post("/google", authLimiter, social.googleSignIn);
router.post("/apple", authLimiter, social.appleSignIn);

router.post("/forgot-password", emailLimiter, c.forgotPassword);
router.post("/verify-reset-otp", authLimiter, c.verifyResetOtp);
router.post("/reset-password", authLimiter, c.resetPassword);

router.get("/me", authenticate, c.me);
router.patch("/me", authenticate, c.updateMe);
router.post("/change-password", authenticate, c.changePassword);
router.post("/logout", authenticate, c.logout);
router.delete("/me", authenticate, requireRole("customer"), c.deleteAccount);

module.exports = router;
