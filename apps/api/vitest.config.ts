import { defineConfig } from "vitest/config";

// Tests use their own database and Redis key prefix so dev / seed data is never touched.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://qwik:qwik@localhost:5433/qwik_test?schema=public";

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./test/global-setup.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      QUEUE_PREFIX: "tf-test",
      ENABLE_DEV_TOOLS: "true",
      WEB_PUBLIC_URL: "http://localhost:3000",
      WHATSAPP_APP_SECRET: "test-app-secret",
      WHATSAPP_VERIFY_TOKEN: "test-verify-token",
      // Force the dev outbox provider even if real credentials exist in .env.
      WHATSAPP_ACCESS_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
      // Push is enabled in tests; a fake sender records what would be delivered.
      VAPID_PUBLIC_KEY: "test-public-key",
      VAPID_PRIVATE_KEY: "test-private-key",
    },
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
