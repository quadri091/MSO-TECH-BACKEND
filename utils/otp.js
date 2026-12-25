const crypto = require("crypto");
const { OTP_TTL_MS, OTP_RESEND_MS, OTP_MAX_ATTEMPTS } = require("../config/constants");
const { HttpError } = require("./errors");

const hashOtp = (code) =>
  crypto
    .createHmac("sha256", process.env.jwtSecretKey || "dev")
    .update(String(code).trim())
    .digest("hex");

const safeEqual = (a, b) => {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

// Sets the OTP fields on a user document (the caller saves) and returns the plain code.
const issueOtp = (user, purpose) => {
  if (user.otpSentAt && Date.now() - user.otpSentAt.getTime() < OTP_RESEND_MS) {
    throw new HttpError(429, "Please wait a minute before asking for another code");
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  user.otpHash = hashOtp(code);
  user.otpPurpose = purpose;
  user.otpExpiry = new Date(Date.now() + OTP_TTL_MS);
  user.otpAttempts = 0;
  user.otpSentAt = new Date();
  return code;
};

const clearOtp = (user) => {
  user.otpHash = undefined;
  user.otpPurpose = undefined;
  user.otpExpiry = undefined;
  user.otpAttempts = 0;
};

// Returns "ok" | "invalid" | "expired" | "locked". The caller must save the user either way,
// because wrong guesses are counted on the document.
const checkOtp = (user, purpose, code) => {
  if (!user.otpHash || user.otpPurpose !== purpose) return "invalid";
  if (user.otpAttempts >= OTP_MAX_ATTEMPTS) return "locked";
  if (!user.otpExpiry || user.otpExpiry < new Date()) {
    clearOtp(user);
    return "expired";
  }
  if (!safeEqual(hashOtp(code), user.otpHash)) {
    user.otpAttempts += 1;
    return "invalid";
  }
  clearOtp(user);
  return "ok";
};

const throwOtpError = (result) => {
  if (result === "expired") throw new HttpError(400, "That code has expired. Ask for a new one.");
  if (result === "locked")
    throw new HttpError(429, "Too many wrong attempts. Ask for a new code.");
  throw new HttpError(400, "That code is not correct");
};

module.exports = { issueOtp, checkOtp, clearOtp, throwOtpError, hashOtp };
