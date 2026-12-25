const express = require("express");
const { authenticate } = require("../middleware/auth");
const requireRole = require("../middleware/role");
const { uploadImage } = require("../utils/cloudinary");

const router = express.Router();

// Staff only. Body: { image: "data:image/jpeg;base64,..." }
router.post("/image", authenticate, requireRole("admin", "superadmin"), async (req, res) => {
  const url = await uploadImage(req.body.image, "mso-tech/uploads");
  res.json({ message: "Uploaded", data: { url } });
});

module.exports = router;
