const express = require("express");
const c = require("../controllers/location");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");

const router = express.Router();
router.use(authenticate, requireRole("customer"));

router.get("/mine", c.list);
router.post("/create", c.create);
router.get("/search", c.search);
router.get("/reverse", c.reverse);
router.patch("/:id", c.update);
router.delete("/:id", c.remove);

module.exports = router;
