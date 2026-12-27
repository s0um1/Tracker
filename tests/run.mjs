// Runs the tests against a throwaway local MongoDB, never the database in .env.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const port = 27000 + Math.floor(Math.random() * 900);
const dir = mkdtempSync(join(tmpdir(), "gh-test-"));
const mongod = spawn("mongod", ["--dbpath", dir, "--port", String(port), "--bind_ip", "127.0.0.1", "--quiet"], {
  stdio: "ignore",
});
mongod.on("error", () => {
  console.error("Tests need `mongod` on your PATH (brew install mongodb-community).");
  process.exit(1);
});

const result = spawnSync(process.execPath, ["--import", "./tests/setup.mjs", "--test", "--test-force-exit", "tests/app.test.mts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    MONGODB_URI: `mongodb://127.0.0.1:${port}/growthhub-test`,
    SESSION_SECRET: "test-secret",
    AUTH_RATE_LIMIT_ENABLED: "true",
  },
});
mongod.kill();
await new Promise((resolve) => mongod.on("exit", resolve));
rmSync(dir, { recursive: true, force: true });
process.exit(result.status ?? 1);
