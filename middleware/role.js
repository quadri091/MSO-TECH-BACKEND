const { HttpError } = require("../utils/errors");

const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      throw new HttpError(403, "Access denied");
    }
    next();
  };

module.exports = requireRole;
