// One-off cleanup for a database that used the old driver flow.
//   npm run migrate-to-bus-delivery            shows what it WOULD do (changes nothing)
//   npm run migrate-to-bus-delivery -- --yes   does it
// Safe to run twice.
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../config/db");

(async () => {
  const apply = process.argv.includes("--yes");
  await connectDB();
  const db = mongoose.connection;
  const users = db.collection("users");
  const orders = db.collection("orders");

  const drivers = await users.countDocuments({ role: "driver" });
  const pending = await orders.countDocuments({ status: "pending_payment" });
  const assigned = await orders.countDocuments({ status: "assigned" });
  const withDriverFields = await orders.countDocuments({
    $or: [{ driver: { $exists: true } }, { offer: { $exists: true } }, { applicants: { $exists: true } }, { deliveryCode: { $exists: true } }],
  });

  console.log(`${apply ? "Doing" : "Would do"}:`);
  console.log(`  delete ${drivers} driver account(s)`);
  console.log(`  cancel ${pending} unpaid old order(s) (status pending_payment)`);
  console.log(`  move ${assigned} "assigned" order(s) back to "processing"`);
  console.log(`  remove driver/offer/applicants/delivery code/distance fields from ${withDriverFields} order(s)`);

  if (apply) {
    await users.deleteMany({ role: "driver" });
    await orders.updateMany(
      { status: "pending_payment" },
      { $set: { status: "cancelled" }, $push: { history: { status: "cancelled", note: "Closed when delivery moved to buses", by: "system", at: new Date() } } },
    );
    await orders.updateMany(
      { status: "assigned" },
      { $set: { status: "processing" }, $push: { history: { status: "processing", note: "Driver delivery ended: the shop will hand it to a bus", by: "system", at: new Date() } } },
    );
    await orders.updateMany({}, { $unset: { driver: "", offer: "", applicants: "", deliveryCode: "", store: "", distance: "", duration: "" } });
    console.log("Done.");
  } else {
    console.log("\nNothing was changed. Add --yes to apply.");
  }
  await mongoose.disconnect();
})().catch((e) => {
  console.error("Failed:", e.message);
  process.exit(1);
});
