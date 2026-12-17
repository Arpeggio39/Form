import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../src/worker.ts";
import worker from "../src/worker.ts";
import { signature } from "../src/signature.ts";

const env: Env = { DISCORD_BOT_TOKEN: "bot-token", RELAY_SECRET: "relay-secret" };

function gasJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u0080-\uffff]/g, (character) => {
    return `\\u${`0000${character.charCodeAt(0).toString(16)}`.slice(-4)}`;
  });
}

async function signed(raw: string, secret = "relay-secret", timestamp = String(Date.now())): Promise<Request> {
  return new Request("https://worker.example/dm", {
    method: "POST",
    headers: {
      "X-Arpeggio-Timestamp": timestamp,
      "X-Arpeggio-Signature": await signature(secret, `${timestamp}\n${raw}`),
    },
    body: raw,
  });
}

test("health is available without credentials", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test("unknown routes and methods are not found", async () => {
  const health = await worker.fetch(new Request("https://worker.example/health", { method: "POST" }), env);
  const missing = await worker.fetch(new Request("https://worker.example/other"), env);
  assert.equal(health.status, 404);
  assert.deepEqual(await health.json(), { error: "not_found" });
  assert.equal(missing.status, 404);
});

test("DM requests require a valid signature", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/dm", { method: "POST", body: "{}" }),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("missing relay configuration is unavailable", async () => {
  const response = await worker.fetch(await signed("{}"), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "not_configured" });
});

test("stale timestamps and uppercase signatures are rejected", async () => {
  const stale = await worker.fetch(await signed("{}", "relay-secret", "1700000000000"), env);
  const raw = "{}";
  const timestamp = String(Date.now());
  const uppercase = await signature(env.RELAY_SECRET ?? "", `${timestamp}\n${raw}`);
  const response = await worker.fetch(new Request("https://worker.example/dm", {
    method: "POST",
    headers: {
      "X-Arpeggio-Timestamp": timestamp,
      "X-Arpeggio-Signature": uppercase.toUpperCase(),
    },
    body: raw,
  }), env);
  assert.equal(stale.status, 401);
  assert.equal(response.status, 401);
});

test("oversized bodies are rejected before Discord is called", async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = () => {
    called = true;
    return Promise.reject(new Error("discord was called"));
  };
  try {
    const response = await worker.fetch(await signed(`{"content":"${"a".repeat(9000)}"}`), env);
    assert.equal(response.status, 413);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("invalid JSON and payloads stay distinct from delivery failures", async () => {
  const invalid = await worker.fetch(await signed("{"), env);
  const payload = await worker.fetch(await signed(JSON.stringify({
    recipientId: "123",
    content: "hello",
    nonce: "ok",
  })), env);
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { error: "invalid_json" });
  assert.equal(payload.status, 400);
  assert.deepEqual(await payload.json(), { error: "invalid_payload" });
  await assert.rejects(async () => worker.fetch(await signed("null"), env));
});

test("Apps Script JSON escaping is accepted and forwarded decoded", async () => {
  const raw = gasJson({
    recipientId: "123456789012345678",
    content: "送信を受け付けました。\n受付番号：01",
    nonce: "nonce_1",
  });
  assert.match(raw, /\\u9001/);
  const seen: { url: string; body: unknown; authorization: string | null; userAgent: string | null }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    seen.push({
      url: String(input),
      body: JSON.parse(String(init?.body)),
      authorization: headers.get("Authorization"),
      userAgent: headers.get("User-Agent"),
    });
    const url = String(input);
    if (url.endsWith("/users/@me/channels")) return Promise.resolve(Response.json({ id: "123456789012345678" }));
    return Promise.resolve(Response.json({ id: "223456789012345678" }));
  };
  try {
    const response = await worker.fetch(await signed(raw), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { channelId: "123456789012345678", messageId: "223456789012345678" });
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(seen.length, 2);
  assert.equal(seen[0]?.authorization, "Bot bot-token");
  assert.equal(seen[0]?.userAgent, "DiscordBot (https://discord.com/developers/applications/1571887931096834168, 1.0)");
  assert.deepEqual(seen[0]?.body, { recipient_id: "123456789012345678" });
  assert.deepEqual(seen[1]?.body, {
    content: "送信を受け付けました。\n受付番号：01",
    allowed_mentions: { parse: [] },
    nonce: "nonce_1",
    enforce_nonce: true,
  });
});

test("Discord rate limits pass through and other rejections become bad gateway", async () => {
  const raw = JSON.stringify({ recipientId: "123456789012345678", content: "hello", nonce: "nonce" });
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(Response.json({ code: 40001 }, { status: 429 }));
  try {
    const limited = await worker.fetch(await signed(raw), env);
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { error: "discord_rejected", discordStatus: 429, discordCode: 40001 });
  } finally {
    globalThis.fetch = original;
  }
  globalThis.fetch = () => Promise.resolve(new Response("nope", { status: 403 }));
  try {
    const rejected = await worker.fetch(await signed(raw), env);
    assert.equal(rejected.status, 502);
    assert.deepEqual(await rejected.json(), { error: "discord_rejected", discordStatus: 403, discordCode: null });
  } finally {
    globalThis.fetch = original;
  }
});

test("invalid Discord ids and network failures do not confirm delivery", async () => {
  const raw = JSON.stringify({ recipientId: "123456789012345678", content: "hello", nonce: "nonce" });
  const original = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(Response.json({ id: "not-a-snowflake" }));
  try {
    const invalid = await worker.fetch(await signed(raw), env);
    assert.equal(invalid.status, 502);
    assert.deepEqual(await invalid.json(), { error: "invalid_discord_response" });
  } finally {
    globalThis.fetch = original;
  }
  globalThis.fetch = () => Promise.reject(new Error("socket"));
  try {
    const failed = await worker.fetch(await signed(raw), env);
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: "delivery_unconfirmed" });
  } finally {
    globalThis.fetch = original;
  }
});
