import { checkEnv, env } from "./config/env.js"; // loads .env first
import { createAuth } from "./config/auth.js";
import { connectDB } from "./config/db.js";
import { app } from "./app.js";

// 1. Stop early with a friendly message if .env is incomplete.
checkEnv();

// 2. Connect to MongoDB before starting the server.
await connectDB();

// 3. Create the BetterAuth instance now that the database is ready.
const auth = createAuth();
console.log("BetterAuth initialized");

// 4. Start listening for requests.
app.listen(env.PORT, () => {
  console.log(`Server running on ${env.PORT}`);
});
