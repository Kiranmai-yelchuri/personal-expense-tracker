import app from "./app.js";
import { getEnvConfig } from "./config/env.js";
import { disconnectDatabase } from "./config/database.js";

const env = getEnvConfig();

const server = app.listen(env.port, env.host, () => {
  console.log(
    `Personal Expense Tracker server running in ${env.nodeEnv} mode at http://${env.host}:${env.port}`
  );
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Startup error: Port ${env.port} is already in use on ${env.host}.`);
  } else if (error.code === "EACCES") {
    console.error(`Startup error: Insufficient privileges to bind to ${env.host}:${env.port}.`);
  } else {
    console.error(`Startup error: ${error.message}`);
  }
  process.exit(1);
});

async function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down HTTP server gracefully...`);
  server.close(async () => {
    await disconnectDatabase();
    console.log("HTTP server and database connections closed.");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
