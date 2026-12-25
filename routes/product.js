const express = require("express");
const c = require("../controllers/product");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();
const staff = [authenticate, requireRole("admin", "superadmin")];

// Public: the shop front reads these without logging in.
router.get("/list", c.listProducts);
router.get("/categories", c.listCategories);
router.get("/deals", c.listDeals);

// Staff
router.get("/admin/list", ...staff, c.adminList);
router.post("/create", ...staff, c.createProduct);
router.put("/:id", ...staff, c.updateProduct);
router.patch("/:id/stock", ...staff, c.setStock);
router.put("/:id/discount", ...staff, c.setDiscount);
router.delete("/:id/discount", ...staff, c.clearDiscount);
router.delete("/:id", ...staff, c.deleteProduct);

router.get("/:id", c.getProduct);

module.exports = router;
