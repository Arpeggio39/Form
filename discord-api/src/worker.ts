import { readRawBody } from "./body.ts";
import { discord, discordHeaders } from "./discord.ts";
import { json } from "./http.ts";
import { equalHex, signature } from "./signature.ts";

export interface Env {
  RELAY_SECRET?: string;
  DISCORD_BOT_TOKEN?: string;
}

interface RelayPayload {
  recipientId: string;
  content: string;
  nonce: string;
}

function isRelayPayload(value: unknown): value is RelayPayload {
  const input = value as { recipientId?: unknown; content?: unknown; nonce?: unknown };
  return typeof input.recipientId === "string"
    && /^\d{15,22}$/.test(input.recipientId)
    && typeof input.content === "string"
    && Boolean(input.content)
    && input.content.length <= 2000
    && typeof input.nonce === "string"
    && /^[A-Za-z0-9_-]{1,25}$/.test(input.nonce);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true });
    if (url.pathname !== "/dm" || request.method !== "POST") return json({ error: "not_found" }, 404);
    if (!env.RELAY_SECRET || !env.DISCORD_BOT_TOKEN) return json({ error: "not_configured" }, 503);

    const timestamp = request.headers.get("X-Arpeggio-Timestamp") || "";
    const provided = request.headers.get("X-Arpeggio-Signature") || "";
    if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 60_000 || !/^[a-f0-9]{64}$/.test(provided)) {
      return json({ error: "unauthorized" }, 401);
    }

    const body = await readRawBody(request);
    if (!body.ok) return json({ error: body.error }, body.status);

    const expected = await signature(env.RELAY_SECRET, `${timestamp}\n${body.raw}`);
    if (!equalHex(provided, expected)) return json({ error: "unauthorized" }, 401);

    let input: unknown;
    try {
      input = JSON.parse(body.raw);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (!isRelayPayload(input)) return json({ error: "invalid_payload" }, 400);

    const headers = discordHeaders(env.DISCORD_BOT_TOKEN);
    try {
      const channel = await discord("users/@me/channels", { recipient_id: input.recipientId }, headers);
      if (!channel.ok) {
        return json(
          { error: "discord_rejected", discordStatus: channel.status, discordCode: channel.code },
          channel.status === 429 ? 429 : 502,
        );
      }
      if (!/^\d{15,22}$/.test(channel.data.id || "")) return json({ error: "invalid_discord_response" }, 502);
      const message = await discord(`channels/${channel.data.id}/messages`, {
        content: input.content,
        allowed_mentions: { parse: [] },
        nonce: input.nonce,
        enforce_nonce: true,
      }, headers);
      if (!message.ok) {
        return json(
          { error: "discord_rejected", discordStatus: message.status, discordCode: message.code },
          message.status === 429 ? 429 : 502,
        );
      }
      if (!/^\d{15,22}$/.test(message.data.id || "")) return json({ error: "invalid_discord_response" }, 502);
      return json({ channelId: channel.data.id, messageId: message.data.id });
    } catch {
      return json({ error: "delivery_unconfirmed" }, 502);
    }
  },
};
