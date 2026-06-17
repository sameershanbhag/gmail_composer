import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "turso", // libsql; works with a local file: URL and remote Turso
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "file:./data/mailroom.db",
    // authToken is only required for a remote Turso database
  },
});
