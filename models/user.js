const mongoose = require("mongoose");
const { ROLES } = require("../config/constants");

// Customers. Staff (admin, superadmin) live in models/staff.js.
// A customer has no location here: delivery addresses are in the locations collection.
const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, select: false }, // empty for Google/Apple-only customers
    userName: { type: String, required: true, trim: true },
    googleSub: { type: String, unique: true, sparse: true },
    appleSub: { type: String, unique: true, sparse: true },
    role: { type: String, enum: [ROLES.CUSTOMER], default: ROLES.CUSTOMER },
    verified: { type: Boolean, default: false },
    profileImage: { type: String, default: "" },

    banned: { type: Boolean, default: false },
    bannedReason: { type: String, default: "" },
    suspendedUntil: { type: Date },
    suspendedReason: { type: String, default: "" },

    // Bumping this signs the person out everywhere (logout, password change, ban).
    tokenVersion: { type: Number, default: 0 },

    // One-time code state. The code itself is stored hashed.
    otpHash: { type: String, select: false },
    otpPurpose: { type: String, select: false },
    otpExpiry: { type: Date, select: false },
    otpAttempts: { type: Number, default: 0, select: false },
    otpSentAt: { type: Date, select: false },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "staff" },
  },
  { timestamps: true },
);

// Customer lists and counts.
userSchema.index({ role: 1 });

module.exports = mongoose.model("user", userSchema);
