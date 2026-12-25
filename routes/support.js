const express = require("express");
const c = require("../controllers/support");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();

// Customers.
router.get("/contact", authenticate, c.contact);
router.post("/", authenticate, requireRole("customer"), c.createTicket);
router.get("/mine", authenticate, requireRole("customer"), c.myTickets);

// Staff: read and answer messages in the dashboard.
const staff = requireRole("admin", "superadmin");
router.get("/admin", authenticate, staff, c.listTickets);
router.post("/admin/:id/reply", authenticate, staff, c.replyTicket);
router.post("/admin/:id/resolve", authenticate, staff, c.resolveTicket);

module.exports = router;
