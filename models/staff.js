const mongoose = require("mongoose");
const { ROLES } = require("../config/constants");

const staffSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    userName: { type: String, required: true, trim: true },
    number: { type: String, required: true, unique: true, trim: true },
    role: { type: String, enum: [ROLES.ADMIN, ROLES.SUPERADMIN], default: ROLES.ADMIN },
    active: { type: Boolean, default: true },
    profileImage: { type: String, default: "" },
    tokenVersion: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "staff" },
  },
  { timestamps: true },
);

module.exports = mongoose.model("staff", staffSchema);
