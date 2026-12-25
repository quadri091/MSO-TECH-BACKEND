// Creates the first superadmin. Run once:  npm run create-superadmin
require("dotenv").config();
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Staff = require("../models/staff");
const { normEmail, normPhone, validPassword } = require("../utils/validate");

(async () => {
  const { SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_NAME, SUPERADMIN_NUMBER } = process.env;
  const email = normEmail(SUPERADMIN_EMAIL);
  const number = normPhone(SUPERADMIN_NUMBER);
  if (!email || !SUPERADMIN_NAME || !number || !validPassword(SUPERADMIN_PASSWORD)) {
    console.error("Set SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD (8+ chars), SUPERADMIN_NAME and SUPERADMIN_NUMBER in .env");
    process.exit(1);
  }
  await connectDB();
  if (await Staff.exists({ role: "superadmin" })) {
    console.log("A superadmin already exists. Nothing was created.");
  } else {
    await Staff.create({
      email,
      userName: SUPERADMIN_NAME,
      number,
      password: await bcrypt.hash(SUPERADMIN_PASSWORD, 12),
      role: "superadmin",
    });
    console.log("Superadmin created:", email, "(now remove SUPERADMIN_PASSWORD from .env)");
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error("Failed:", e.message);
  process.exit(1);
});
