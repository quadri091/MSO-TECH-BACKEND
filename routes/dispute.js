const express = require("express");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");
const c = require("../controllers/dispute");

const router = express.Router();
const staff = requireRole("admin", "superadmin");

// Customers. Only the customer who raised a dispute (and staff) can see or add to it.
router.post("/", authenticate, requireRole("customer"), c.createDispute);
router.get("/mine", authenticate, requireRole("customer"), c.myDisputes);
router.get("/order/:orderNumber", authenticate, c.getDispute);
router.post("/order/:orderNumber/comments", authenticate, c.addComment);
router.post("/order/:orderNumber/evidence", authenticate, c.addEvidence);

// Staff. Review: admin and super admin. Escalate: admin. Resolve and delete: super admin.
router.get("/all", authenticate, staff, c.allDisputes);
router.put("/order/:orderNumber/review", authenticate, staff, c.reviewDispute);
router.put("/order/:orderNumber/escalate", authenticate, requireRole("admin"), c.escalateDispute);
router.put("/order/:orderNumber/resolve", authenticate, requireRole("superadmin"), c.resolveDispute);
router.delete("/order/:orderNumber", authenticate, requireRole("superadmin"), c.deleteDispute);

module.exports = router;
