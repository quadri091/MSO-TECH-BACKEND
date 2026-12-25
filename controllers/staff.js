const bcrypt = require("bcryptjs");
const Staff = require("../models/staff");
const User = require("../models/user");
const { ROLES } = require("../config/constants");
const { HttpError } = require("../utils/errors");
const { assertPhoneFree } = require("../utils/phone");
const { signAccess } = require("../utils/token");
const { presentStaff } = require("../utils/serialize");
const {
  isEmail,
  normEmail,
  normPhone,
  str,
  validPassword,
  isObjectId,
} = require("../utils/validate");

// Admins and the superadmin sign in here (the optional adminCode adds a second secret).
const staffLogin = async (req, res) => {
  const email = normEmail(req.body.email);
  const { password, adminCode } = req.body;
  if (!isEmail(email) || typeof password !== "string" || !password) {
    throw new HttpError(400, "Email and password are required");
  }
  if (process.env.adminCode && adminCode !== process.env.adminCode) {
    throw new HttpError(403, "Invalid admin code");
  }
  const staff = await Staff.findOne({ email }).select("+password");
  const ok = staff ? await bcrypt.compare(password, staff.password) : false;
  if (!staff || !ok) throw new HttpError(401, "Invalid email or password");
  if (!staff.active) throw new HttpError(403, "This staff account has been deactivated");

  res.json({
    message: "Login successful",
    data: { token: signAccess(staff, "staff"), role: staff.role, user: presentStaff(staff) },
  });
};

const staffMe = async (req, res) => {
  res.json({ message: "ok", data: presentStaff(req.user) });
};

// Only a superadmin reaches this (enforced in the route).
const createAdmin = async (req, res) => {
  const email = normEmail(req.body.email);
  const userName = str(req.body.userName, 80);
  const number = normPhone(req.body.number);
  const { password } = req.body;
  if (!isEmail(email) || !userName || !number || !validPassword(password)) {
    throw new HttpError(400, "Name, email, phone number and a password of 8+ characters are required");
  }
  if (await User.exists({ email })) throw new HttpError(409, "A user with this email already exists");

  await assertPhoneFree(number);
  const admin = await Staff.create({
    email,
    userName,
    number,
    password: await bcrypt.hash(password, 12),
    role: ROLES.ADMIN,
    createdBy: req.user._id,
  });
  req.app.get("io")?.to("super").emit("staff:created", presentStaff(admin));
  res.status(201).json({ message: "Admin created", data: presentStaff(admin) });
};

const listStaff = async (req, res) => {
  const filter = req.auth.role === ROLES.SUPERADMIN ? {} : { role: ROLES.ADMIN };
  const staff = await Staff.find(filter).sort({ createdAt: -1 });
  res.json({ message: "ok", data: staff.map(presentStaff) });
};

// Deactivating signs the admin out everywhere straight away.
const setStaffActive = async (req, res) => {
  const { id } = req.params;
  if (!isObjectId(id)) throw new HttpError(400, "Invalid id");
  const target = await Staff.findById(id);
  if (!target) throw new HttpError(404, "Staff member not found");
  if (target.role === ROLES.SUPERADMIN) throw new HttpError(403, "A superadmin can't be deactivated");
  target.active = req.body.active !== false;
  target.tokenVersion += 1;
  await target.save();
  res.json({ message: target.active ? "Admin activated" : "Admin deactivated", data: presentStaff(target) });
};

const deleteStaff = async (req, res) => {
  const { id } = req.params;
  if (!isObjectId(id)) throw new HttpError(400, "Invalid id");
  const target = await Staff.findById(id);
  if (!target) throw new HttpError(404, "Staff member not found");
  if (target.role === ROLES.SUPERADMIN) throw new HttpError(403, "A superadmin can't be deleted");
  await target.deleteOne();
  res.json({ message: "Admin deleted" });
};

module.exports = {
  staffLogin,
  staffMe,
  createAdmin,
  listStaff,
  setStaffActive,
  deleteStaff,
};
