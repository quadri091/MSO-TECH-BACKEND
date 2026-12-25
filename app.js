require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { notFound, errorHandler } = require("./middleware/error");
const { generalLimiter } = require("./middleware/limits");

const createApp = () => {
  const app = express();
  if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

  app.use(helmet());
  const origins = (process.env.CLIENT_URL || "").split(",").map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : true, credentials: true }));

  // Small bodies everywhere, except the routes that carry photos (base64).
  // The Paystack webhook needs the untouched raw body to check its signature.
  const keepRaw = (req, res, buf) => {
    if (req.originalUrl.startsWith("/payments/")) req.rawBody = buf;
  };
  const small = express.json({ limit: "100kb", verify: keepRaw });
  const big = express.json({ limit: "15mb" });
  const carriesPhotos = /^\/(products|staff|uploads|auth\/me|disputes|chat\/orders\/[^/]+|admin\/orders\/[^/]+\/handover)/;
  app.use((req, res, next) => (carriesPhotos.test(req.path) ? big : small)(req, res, next));

  app.use(generalLimiter);

  app.get("/", (req, res) => res.send("MSO TECH API"));
  app.get("/health", (req, res) => res.json({ status: "ok" }));

  app.use("/auth", require("./routes/auth"));
  app.use("/staff", require("./routes/staff"));
  app.use("/products", require("./routes/product"));
  app.use("/cart", require("./routes/cart"));
  app.use("/locations", require("./routes/location"));
  app.use("/orders", require("./routes/order"));
  app.use("/payments", require("./routes/payment"));
  app.use("/admin", require("./routes/admin"));
  app.use("/notifications", require("./routes/notifications"));
  app.use("/support", require("./routes/support"));
  app.use("/chat", require("./routes/chat"));
  app.use("/disputes", require("./routes/dispute"));
  app.use("/uploads", require("./routes/upload"));

  app.use(notFound);
  app.use(errorHandler);
  return app;
};

module.exports = createApp;
