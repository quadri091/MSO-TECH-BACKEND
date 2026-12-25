const jwt = require("jsonwebtoken");

const secret = () => {
  const s = process.env.jwtSecretKey;
  if (!s) throw new Error("jwtSecretKey is not set");
  return s;
};

const signAccess = (doc, kind) =>
  jwt.sign({ id: doc.id, kind, role: doc.role, tv: doc.tokenVersion || 0 }, secret(), {
    expiresIn:
      kind === "staff"
        ? process.env.STAFF_TOKEN_TTL || "8h"
        : process.env.ACCESS_TOKEN_TTL || "7d",
  });

// Short-lived token for one specific step (e.g. resetting a password).
const signPurpose = (purpose, payload, expiresIn = "10m") =>
  jwt.sign({ ...payload, purpose }, secret(), { expiresIn });

const verifyToken = (token) => jwt.verify(token, secret());

module.exports = { signAccess, signPurpose, verifyToken };
