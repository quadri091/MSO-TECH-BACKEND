const express = require("express");
const c = require("../controllers/chat");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/unread", c.unread);
router.get("/orders/:id", c.listMessages);
router.post("/orders/:id/read", c.markRead);
router.post("/orders/:id", c.sendMessage);
router.get("/orders/:id/contacts", c.contacts);

module.exports = router;
