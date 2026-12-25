require("dotenv").config();
const http = require("http");
const { Server } = require("socket.io");
const connectDB = require("./config/db");
const createApp = require("./app");
const { setupSocket } = require("./socket");

const start = async () => {
  const secret = process.env.jwtSecretKey || "";
  if (secret.length < 32) {
    console.error("jwtSecretKey must be set and at least 32 characters long.");
    process.exit(1);
  }

  await connectDB();

  const app = createApp();
  const server = http.createServer(app);
  const origins = (process.env.CLIENT_URL || "").split(",").map((s) => s.trim()).filter(Boolean);
  const io = new Server(server, { cors: { origin: origins.length ? origins : true } });
  app.set("io", io);
  setupSocket(io);

  const port = Number(process.env.PORT) || 8000;
  server.listen(port, "0.0.0.0", () => console.log(`MSO TECH API running on port ${port}`));
};

start().catch((error) => {
  console.error("Failed to start:", error.message);
  process.exit(1);
});
