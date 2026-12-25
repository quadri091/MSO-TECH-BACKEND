const { HttpError } = require("../utils/errors");

const prettyField = (f) => {
  if (f === "number") return "phone number";
  if (f === "googleSub" || f === "appleSub") return "social account";
  return String(f).replace(/\./g, " ");
};

const notFound = (req, res) =>
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });

// Express 5 forwards errors thrown inside async handlers here automatically.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, ...(err.extra || {}) });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || "value";
    return res.status(409).json({ message: `This ${prettyField(field)} is already in use`, field });
  }
  if (err.name === "ValidationError") {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({ message: first?.message || "Invalid data" });
  }
  if (err.name === "CastError") return res.status(400).json({ message: "Invalid id or value" });
  if (err.type === "entity.too.large") return res.status(413).json({ message: "Request is too large" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
  console.error(err);
  return res.status(500).json({ message: "Server error" });
};

module.exports = { notFound, errorHandler };
