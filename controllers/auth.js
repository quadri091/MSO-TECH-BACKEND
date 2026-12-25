const bcrypt = require("bcryptjs");
const User = require("../models/user");
const Staff = require("../models/staff");
const Location = require("../models/location");
const Cart = require("../models/cart");
const { ROLES } = require("../config/constants");
const { HttpError } = require("../utils/errors");
const { issueOtp, checkOtp, throwOtpError } = require("../utils/otp");
const { sendOtpEmail } = require("../utils/email");
const { signAccess, signPurpose, verifyToken } = require("../utils/token");
const { uploadImage } = require("../utils/cloudinary");
const { presentUser } = require("../utils/serialize");
const { assertAccess } = require("../middleware/auth");
const { isEmail, normEmail, str, validPassword } = require("../utils/validate");

// bcrypt compare against this when the email is unknown, so timing doesn't reveal accounts.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const sessionFor = (user) => ({
  token: signAccess(user, "user"),
  role: user.role,
  user: presentUser(user),
});

const emailOtp = async (user, purpose) => {
  const code = issueOtp(user, purpose);
  await user.save();
  try {
    await sendOtpEmail(user.email, code, user.userName, purpose);
  } catch (error) {
    console.error("OTP email failed:", error.message);
    throw new HttpError(502, "We could not send the email. Please try again.");
  }
};

// Customers register themselves.
const signup = async (req, res) => {
  const email = normEmail(req.body.email);
  const userName = str(req.body.userName, 80);
  const { password } = req.body;

  if (!isEmail(email) || !userName || !password) {
    throw new HttpError(400, "Name, email and password are required");
  }
  if (!validPassword(password)) throw new HttpError(400, "Password must be at least 8 characters");
  if (await Staff.exists({ email })) throw new HttpError(409, "An account with this email already exists");

  let user = await User.findOne({ email }).select("+password");
  if (user && (user.verified || user.role !== ROLES.CUSTOMER)) {
    throw new HttpError(409, "An account with this email already exists");
  }
  // An unverified sign-up can be redone: whoever proves the email by OTP owns it.
  if (!user) user = new User({ email, role: ROLES.CUSTOMER });
  user.userName = userName;
  user.password = await bcrypt.hash(password, 12);
  user.verified = false;

  await emailOtp(user, "verify");
  res.status(201).json({ message: "We sent a 6-digit code to your email", data: { email } });
};

const resendOtp = async (req, res) => {
  const email = normEmail(req.body.email);
  if (!isEmail(email)) throw new HttpError(400, "A valid email is required");
  const user = await User.findOne({ email }).select("+otpSentAt");
  // Same answer whether or not the account exists.
  if (user && !user.verified) await emailOtp(user, "verify");
  res.json({ message: "If that email is waiting for verification, a new code is on its way" });
};

const verifyOtp = async (req, res) => {
  const email = normEmail(req.body.email);
  const otp = String(req.body.otp || "").trim();
  if (!isEmail(email) || !otp) throw new HttpError(400, "Email and code are required");

  const user = await User.findOne({ email }).select("+otpHash +otpPurpose +otpExpiry +otpAttempts");
  if (!user) throw new HttpError(400, "That code is not correct");

  const result = checkOtp(user, "verify", otp);
  if (result !== "ok") {
    await user.save(); // keeps the wrong-attempt count
    throwOtpError(result);
  }
  user.verified = true;
  await user.save();

  req.app.get("io")?.to("admins").emit("customer:new", presentUser(user));
  res.json({ message: "Email verified", data: sessionFor(user) });
};

// Customers sign in here. Staff use /staff/login.
const login = async (req, res) => {
  const email = normEmail(req.body.email);
  const { password } = req.body;
  if (!isEmail(email) || typeof password !== "string" || !password) {
    throw new HttpError(400, "Email and password are required");
  }

  const user = await User.findOne({ email }).select("+password");
  const ok = await bcrypt.compare(password, user?.password || DUMMY_HASH);
  if (!user) throw new HttpError(401, "Invalid email or password");
  if (!user.password) {
    throw new HttpError(400, "This account uses Google or Apple. Use that button to sign in.");
  }
  if (!ok) throw new HttpError(401, "Invalid email or password");

  assertAccess(user);
  res.json({ message: "Login successful", data: sessionFor(user) });
};

const me = async (req, res) => {
  res.json({ message: "ok", data: presentUser(req.user) });
};

const updateMe = async (req, res) => {
  const user = req.user;
  if (req.body.userName !== undefined) {
    const name = str(req.body.userName, 80);
    if (!name) throw new HttpError(400, "Name can't be empty");
    user.userName = name;
  }
  if (req.body.profileImage) {
    user.profileImage = await uploadImage(req.body.profileImage, "mso-tech/profiles");
  }
  await user.save();
  res.json({ message: "Profile updated", data: presentUser(user) });
};

const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!validPassword(newPassword)) throw new HttpError(400, "New password must be at least 8 characters");
  const user = await User.findById(req.user.id).select("+password");
  if (user.password) {
    if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password))) {
      throw new HttpError(401, "Current password is not correct");
    }
  }
  user.password = await bcrypt.hash(newPassword, 12);
  user.tokenVersion += 1; // signs out every other device
  await user.save();
  res.json({ message: "Password changed", data: sessionFor(user) });
};

// Forgot password: email -> code -> short-lived reset token -> new password.
const forgotPassword = async (req, res) => {
  const email = normEmail(req.body.email);
  if (!isEmail(email)) throw new HttpError(400, "A valid email is required");
  const user = await User.findOne({ email }).select("+otpSentAt");
  if (user && user.verified && !user.banned) await emailOtp(user, "reset");
  res.json({ message: "If an account exists for that email, a code is on its way" });
};

const verifyResetOtp = async (req, res) => {
  const email = normEmail(req.body.email);
  const otp = String(req.body.otp || "").trim();
  if (!isEmail(email) || !otp) throw new HttpError(400, "Email and code are required");

  const user = await User.findOne({ email }).select("+otpHash +otpPurpose +otpExpiry +otpAttempts");
  if (!user) throw new HttpError(400, "That code is not correct");
  const result = checkOtp(user, "reset", otp);
  if (result !== "ok") {
    await user.save();
    throwOtpError(result);
  }
  await user.save();
  const resetToken = signPurpose("reset", { id: user.id, tv: user.tokenVersion }, "10m");
  res.json({ message: "Code confirmed", data: { resetToken } });
};

const resetPassword = async (req, res) => {
  const { resetToken, newPassword } = req.body;
  if (!resetToken || !validPassword(newPassword)) {
    throw new HttpError(400, "A reset token and a password of at least 8 characters are required");
  }
  let payload;
  try {
    payload = verifyToken(resetToken);
  } catch (error) {
    throw new HttpError(401, "This reset link has expired. Start again.");
  }
  if (payload.purpose !== "reset") throw new HttpError(401, "Invalid reset token");

  const user = await User.findById(payload.id).select("+password");
  // The token carries the tokenVersion, so it only works once.
  if (!user || user.tokenVersion !== payload.tv) {
    throw new HttpError(401, "This reset link has already been used. Start again.");
  }
  user.password = await bcrypt.hash(newPassword, 12);
  user.tokenVersion += 1;
  await user.save();
  res.json({ message: "Password updated. You can sign in now." });
};

const logout = async (req, res) => {
  req.user.tokenVersion += 1;
  await req.user.save();
  res.json({ message: "Signed out" });
};

// App Store rule: an app that lets people create an account must let them delete it.
const deleteAccount = async (req, res) => {
  if (req.user.role !== ROLES.CUSTOMER) {
    throw new HttpError(403, "Only customer accounts can be deleted here");
  }
  const user = await User.findById(req.user.id).select("+password");
  if (user.password) {
    if (!req.body.password || !(await bcrypt.compare(req.body.password, user.password))) {
      throw new HttpError(401, "Password is not correct");
    }
  } else if (req.body.confirm !== "DELETE") {
    throw new HttpError(400, 'Type "DELETE" to confirm');
  }
  await Promise.all([
    Location.deleteMany({ userId: user._id }),
    Cart.deleteMany({ user: user._id }),
    User.deleteOne({ _id: user._id }),
  ]);
  res.json({ message: "Your account has been deleted" });
};

module.exports = {
  signup,
  resendOtp,
  verifyOtp,
  login,
  me,
  updateMe,
  changePassword,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  logout,
  deleteAccount,
};
