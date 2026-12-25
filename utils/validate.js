const OBJECT_ID = /^[a-f0-9]{24}$/i;

const isObjectId = (v) => typeof v === "string" && OBJECT_ID.test(v);
const normEmail = (v) => String(v || "").trim().toLowerCase();
const isEmail = (v) =>
  typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const normPhone = (v) => {
  const s = String(v || "").replace(/[\s()-]/g, "");
  return /^\+?\d{7,15}$/.test(s) ? s : null;
};
const str = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const validPassword = (p) => typeof p === "string" && p.length >= 8 && p.length <= 128;
const isCoords = (lng, lat) =>
  Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePage = (query, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};

module.exports = {
  isObjectId,
  normEmail,
  isEmail,
  normPhone,
  str,
  validPassword,
  isCoords,
  escapeRegex,
  parsePage,
};
