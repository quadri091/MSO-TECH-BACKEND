const express = require("express");
const c = require("../controllers/admin");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();
router.use(authenticate, requireRole("admin", "superadmin"));

router.get("/dashboard", c.dashboard);

router.get("/orders", c.listOrders);
router.get("/orders/:id", c.getOrder);
router.post("/orders/:id/quote", c.setQuote); // { deliveryFee, note }
router.post("/orders/:id/handover", c.handover); // bus details + photos
router.patch("/orders/:id/status", c.setStatus);
router.post("/orders/:id/refunded", c.markRefunded);
router.post("/orders/:id/clear-attention", c.clearAttention);

router.get("/customers", c.listCustomers);
router.patch("/users/:id/ban", c.setBanned);
router.patch("/users/:id/suspend", c.setSuspended);

module.exports = router;
