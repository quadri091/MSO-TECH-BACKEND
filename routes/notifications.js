const express = require("express");
const c = require("../controllers/notifications");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/", c.list);
router.post("/read-all", c.markAllRead);
router.delete("/", c.clear);
router.patch("/:id/read", c.markRead);
router.delete("/:id", c.remove);

module.exports = router;
