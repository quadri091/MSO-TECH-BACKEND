const express = require("express");
const c = require("../controllers/order");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();
router.use(authenticate, requireRole("customer"));

router.post("/request", c.request);
router.get("/", c.myOrders);
router.get("/:id", c.getOrder);
router.post("/:id/pay", c.pay);
router.post("/:id/verify-payment", c.verifyPayment);
router.post("/:id/cancel", c.cancel);
router.post("/:id/received", c.received);

module.exports = router;
