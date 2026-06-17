import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { env } from "@/lib/env";
import * as schema from "./schema";

// Ensure the parent dir exists for file-backed libsql databases.
const url = env.DATABASE_URL;
if (url.startsWith("file:")) {
  const filePath = url.slice("file:".length);
  const dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

const client = createClient({ url });

export const db = drizzle(client, { schema });
export type DB = typeof db;
export { schema };
