import { checkEnv, env } from "./config/env.js"; // loads .env first
import { connectDB } from "./config/db.js";
import { app } from "./app.js";

// 1. Stop early with a friendly message if .env is incomplete.
checkEnv();

// Log stray rejections instead of losing them silently.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason instanceof Error ? reason.message : reason);
});

// 2. Connect to MongoDB before starting the server.
// A failure does not crash the process: the request guard answers 503
// until the database is reachable again.
try {
  await connectDB();
} catch {
  console.error("Starting without MongoDB. Database routes will answer 503 until it connects.");
}

// 3. Start listening for requests.
app.listen(env.PORT, () => {
  console.log(`Server running on ${env.PORT}`);
});
