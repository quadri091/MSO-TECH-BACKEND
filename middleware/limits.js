const { rateLimit } = require("express-rate-limit");

const make = (windowMinutes, max, message) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message },
  });

// Login, signup, social sign-in, OTP check
const authLimiter = make(15, 30, "Too many attempts. Try again in a few minutes.");
// Anything that sends an email
const emailLimiter = make(15, 8, "Too many email requests. Try again in a few minutes.");
// Everything else
const generalLimiter = make(1, 300, "Too many requests. Slow down.");

module.exports = { authLimiter, emailLimiter, generalLimiter };
