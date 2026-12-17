import fs from "fs";
import path from "path";
import { Client } from "pg";

export default async function globalSetup(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return;

  const sql = fs.readFileSync(
    path.join(process.cwd(), "db/novastore_postgresql.sql"),
    "utf-8",
  );

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
