import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Redis } from "ioredis";

/** Apply migrations to the test database and clear test-only Redis keys before the suite. */
export default async function setup() {
  const dbDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../packages/db");
  const url =
    process.env.TEST_DATABASE_URL ?? "postgresql://tokenflow:tokenflow@localhost:5433/tokenflow_test?schema=public";
  execSync("npx prisma migrate deploy", { cwd: dbDir, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });

  // Old delayed jobs (e.g. no-show timers) from previous runs must not fire into this run.
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6380");
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", "tf-test:*", "COUNT", 500);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== "0");
  await redis.quit();
}
