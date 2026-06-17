/**
 * Apply generated SQL migrations. For local dev you can also use
 * `npm run db:push` (drizzle-kit push) to sync the schema without migration
 * files. This script is the path used in CI / the SaaS lift.
 */
import { migrate } from "drizzle-orm/libsql/migrator";
import { db } from "./client";

async function main() {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("✓ migrations applied");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
