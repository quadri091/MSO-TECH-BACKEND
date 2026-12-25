const express = require("express");
const c = require("../controllers/staff");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");
const { authLimiter } = require("../middleware/limits");

const router = express.Router();
const staff = [authenticate, requireRole("admin", "superadmin")];
const superOnly = [authenticate, requireRole("superadmin")];

router.post("/login", authLimiter, c.staffLogin);
router.get("/me", ...staff, c.staffMe);
router.get("/all", ...staff, c.listStaff);

router.post("/create-admin", ...superOnly, c.createAdmin); // superadmin creates admins
router.patch("/:id/active", ...superOnly, c.setStaffActive);
router.delete("/:id", ...superOnly, c.deleteStaff);

module.exports = router;
