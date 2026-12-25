// One-time fix for a database that already holds products from the OLD backend, where a deal
// was a second product ("IPhone 15 Deal") with its own price and `oldPrice`.
// It folds each deal into its normal product as a percentage discount and converts the fields.
// BACK UP YOUR DATABASE FIRST.   npm run migrate-products
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../config/db");

(async () => {
  await connectDB();
  const col = mongoose.connection.collection("products");
  const docs = await col.find({ basePrice: { $exists: false } }).toArray();
  if (!docs.length) {
    console.log("Nothing to migrate.");
    return mongoose.disconnect();
  }

  const deals = docs.filter((d) => d.onDeal);
  const normal = docs.filter((d) => !d.onDeal);
  let converted = 0, merged = 0, created = 0;

  for (const d of normal) {
    await col.updateOne(
      { _id: d._id },
      {
        $set: {
          basePrice: d.price,
          images: d.image ? [d.image] : [],
          stock: typeof d.stock === "number" ? d.stock : 25,
          isActive: true,
          updatedAt: new Date(),
        },
        $unset: { price: "", image: "", onDeal: "", oldPrice: "" },
      },
    );
    converted++;
  }

  for (const d of deals) {
    const baseName = String(d.name).replace(/\s+Deal$/i, "");
    const percent = d.oldPrice > 0 ? Math.round((1 - d.price / d.oldPrice) * 100) : 0;
    const discount = { type: "percent", value: percent, label: "Deal" };
    const target = await col.findOne({ name: baseName });
    if (target) {
      await col.updateOne({ _id: target._id }, { $set: { discount } });
      await col.deleteOne({ _id: d._id });
      merged++;
    } else {
      // A deal with no normal version: keep it as one product, renamed, with the discount on it.
      await col.updateOne(
        { _id: d._id },
        {
          $set: {
            name: baseName,
            basePrice: d.oldPrice || d.price,
            images: d.image ? [d.image] : [],
            stock: 25,
            isActive: true,
            discount,
            updatedAt: new Date(),
          },
          $unset: { price: "", image: "", onDeal: "", oldPrice: "" },
        },
      );
      created++;
    }
  }

  // The old unique index was (name, onDeal). The new one is on name alone.
  try { await col.dropIndex("name_1_onDeal_1"); } catch (e) { /* not there */ }

  console.log(`Converted ${converted}, merged ${merged} deals into their products, kept ${created} stand-alone deals.`);
  console.log("Stock was set to a placeholder of 25 where missing. Set real numbers in the admin dashboard.");
  await mongoose.disconnect();
})().catch((e) => {
  console.error("Migration failed:", e.message);
  process.exit(1);
});
