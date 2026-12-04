import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { dirname } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const port = 39731;
const root = dirname(fileURLToPath(import.meta.url));

async function waitForServer(url) {
  const started = Date.now();
  while (Date.now() - started < 2000) {
    try {
      const reply = await fetch(url);
      if (reply.ok) return;
    } catch {
      // Сервер ещё поднимается.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("server did not start");
}

async function stop(child) {
  child.kill();
  if (child.exitCode === null && child.signalCode === null) {
    await once(child, "exit");
  }
}

// Отдельный порт, чтобы не задеть сервер, уже запущенный на 3000.
test("сбой модели возвращает manual_review", { timeout: 10_000 }, async () => {
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  try {
    await waitForServer(`http://127.0.0.1:${port}/`);
    const reply = await fetch(`http://127.0.0.1:${port}/api/triage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "заказ [error]" }),
    });
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), {
      status: "manual_review",
      topic: null,
      draft: null,
    });
  } finally {
    await stop(child);
  }
});
