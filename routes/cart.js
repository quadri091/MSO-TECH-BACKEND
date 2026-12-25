const express = require("express");
const c = require("../controllers/cart");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();
router.use(authenticate, requireRole("customer"));

router.get("/", c.getCart);
router.post("/items", c.addItem);
router.put("/items/:productId", c.setQuantity);
router.delete("/items/:productId", c.removeItem);
router.delete("/", c.clearCart);

module.exports = router;
