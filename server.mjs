import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));

const MODEL_DEADLINE_MS = 300;
const TOPICS = new Set(["delivery", "pricing", "other"]);
const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function parseTriageText(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const { text } = payload;
  if (typeof text !== "string" || text.length === 0) {
    return null;
  }
  return text;
}

// Имитатор слушает signal и сам обрывает [timeout] на этой границе.
async function classifyWithin(text, ms) {
  return classify(text, { signal: AbortSignal.timeout(ms) });
}

// Тема из списка и черновик, в котором после trim есть текст. Иначе null.
function parseModelResult(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const { topic, draft } = payload;
  if (!TOPICS.has(topic)) return null;
  if (typeof draft !== "string" || draft.trim().length === 0) return null;
  return { topic, draft };
}

async function handleTriage(request, response) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = parseTriageText(Buffer.concat(chunks).toString("utf8"));
  if (text === null) {
    return json(response, 400, { status: "invalid_input" });
  }
  try {
    const raw = await classifyWithin(text, MODEL_DEADLINE_MS);
    const result = parseModelResult(raw);
    if (result === null) {
      return json(response, 200, MANUAL_REVIEW);
    }
    return json(response, 200, { status: "ready", ...result });
  } catch {
    return json(response, 200, MANUAL_REVIEW);
  }
}

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || request.url !== "/api/triage") {
    return json(response, 404, { status: "not_found" });
  }
  try {
    await handleTriage(request, response);
  } catch {
    json(response, 500, { status: "server_error" });
  }
}).listen(Number(process.env.PORT || 3000), "127.0.0.1");
