const mongoose = require("mongoose");

const connectDB = async () => {
  if (!process.env.LINK) {
    throw new Error("Missing MongoDB connection string in process.env.LINK");
  }
  await mongoose.connect(process.env.LINK, {
    serverSelectionTimeoutMS: 30000,
    socketTimeoutMS: 45000,
    connectTimeoutMS: 30000,
  });
  console.log("Database connected");
};

module.exports = connectDB;
