const express = require("express");
const { paystackWebhook } = require("../controllers/order");

const router = express.Router();
// Public on purpose: Paystack calls it. The signature check is the lock.
router.post("/paystack/webhook", paystackWebhook);

module.exports = router;
