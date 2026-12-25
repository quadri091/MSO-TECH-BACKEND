const User = require("../models/user");
const Staff = require("../models/staff");
const { verifyToken } = require("../utils/token");
const { HttpError } = require("../utils/errors");
const formatDate = (d) => new Date(d).toISOString().replace("T", " ").slice(0, 16) + " UTC";

// Throws if this person may not use the app right now. Used on every request, so a ban or
// suspension takes effect immediately, not when the token expires.
const assertAccess = (user) => {
  if (!user.verified) {
    throw new HttpError(403, "Please verify your email first", { status: "not-verified" });
  }
  if (user.banned) throw new HttpError(403, "This account has been banned");
  // Only customers use the user collection now. Any leftover driver account is closed.
  if (user.role && user.role !== "customer") {
    throw new HttpError(403, "This account type is no longer available");
  }
  if (user.suspendedUntil && user.suspendedUntil > new Date()) {
    throw new HttpError(403, `This account is suspended until ${formatDate(user.suspendedUntil)}`);
  }
};

// Turns a bearer token into { doc, kind } or throws 401/403. Shared by HTTP and sockets.
const loadAuth = async (token) => {
  let payload;
  try {
    payload = verifyToken(token);
  } catch (error) {
    throw new HttpError(401, "Your session has expired. Please sign in again.");
  }
  if (payload.purpose || !payload.id) throw new HttpError(401, "Invalid token");

  const Model = payload.kind === "staff" ? Staff : User;
  const doc = await Model.findById(payload.id);
  if (!doc || (doc.tokenVersion || 0) !== (payload.tv || 0)) {
    throw new HttpError(401, "Your session has expired. Please sign in again.");
  }
  if (payload.kind === "staff") {
    if (!doc.active) throw new HttpError(403, "This staff account has been deactivated");
  } else {
    assertAccess(doc);
  }
  return { doc, kind: payload.kind };
};

const authenticate = async (req, res, next) => {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) throw new HttpError(401, "Token is required");
  const { doc, kind } = await loadAuth(header.slice(7).trim());
  req.user = doc;
  req.auth = { id: doc.id, role: doc.role, kind };
  next();
};

module.exports = { authenticate, loadAuth, assertAccess };
