const cloudinary = require("cloudinary").v2;
const { HttpError } = require("./errors");

cloudinary.config({
  cloud_name: process.env.cloudname,
  api_key: process.env.cloudApiKey,
  api_secret: process.env.cloudApiSecret,
});

// Accepts an https URL (kept as is) or a base64 data URL (uploaded). Anything else is rejected.
const uploadImage = async (file, folder = "mso-tech") => {
  if (typeof file !== "string" || !file) throw new HttpError(400, "An image is required");
  if (/^https?:\/\//i.test(file)) return file;
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(file)) {
    throw new HttpError(400, "Images must be png, jpg, webp or gif");
  }
  if (!process.env.cloudname) throw new HttpError(500, "Photo uploads are not configured");
  const result = await cloudinary.uploader.upload(file, { folder, resource_type: "image" });
  return result.secure_url;
};

const uploadImages = async (files, folder, max = 8) => {
  if (!Array.isArray(files)) return [];
  const out = [];
  for (const f of files.slice(0, max)) out.push(await uploadImage(f, folder));
  return out;
};

module.exports = { uploadImage, uploadImages };
