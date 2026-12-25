// Loads data/products.json into an empty or existing database. Safe to run again:
// products that already exist (matched by name) are skipped.   npm run seed-products
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Product = require("../models/product");
const products = require("../data/products.json");

(async () => {
  await connectDB();
  let added = 0;
  for (const p of products) {
    if (await Product.exists({ name: p.name })) continue;
    await Product.create(p);
    added++;
  }
  console.log(`Seed finished: ${added} added, ${products.length - added} already there.`);
  console.log("Stock was set to a placeholder of 25. Set the real numbers in the admin dashboard.");
  await mongoose.disconnect();
})().catch((e) => {
  console.error("Seed failed:", e.message);
  process.exit(1);
});
