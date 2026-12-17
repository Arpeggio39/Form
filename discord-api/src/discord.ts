const APP_ID = "1571887931096834168";

export interface DiscordFailure {
  ok: false;
  status: number;
  code: number | null;
}

export interface DiscordSuccess {
  ok: true;
  data: { id?: string };
}

export type DiscordResult = DiscordFailure | DiscordSuccess;

export function discordHeaders(botToken: string): Record<string, string> {
  return {
    Authorization: `Bot ${botToken}`,
    "Content-Type": "application/json",
    "User-Agent": `DiscordBot (https://discord.com/developers/applications/${APP_ID}, 1.0)`,
  };
}

export async function discord(path: string, body: unknown, headers: Record<string, string>): Promise<DiscordResult> {
  const response = await fetch(`https://discord.com/api/v10/${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  let data: unknown = {};
  try {
    data = await response.json();
  } catch {
    // Discord sometimes returns an empty or non-JSON body.
  }
  const payload = data as { id?: string; code?: unknown };
  if (!response.ok) {
    return { ok: false, status: response.status, code: typeof payload.code === "number" ? payload.code : null };
  }
  return { ok: true, data: payload };
}
