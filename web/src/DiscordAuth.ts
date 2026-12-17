interface PendingLogin {
  challenge: string;
  expires: number;
  status: string;
  user?: SessionUser;
}

interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
}

interface SessionRecord {
  user: SessionUser;
  csrf: string;
  expires: number;
}

interface OAuthToken {
  scope?: string;
  access_token: string;
}

interface DiscordUser {
  id?: string;
  username: string;
  global_name?: string;
  verified?: boolean;
  email?: string;
}

function beginLogin(challenge: string): { state: string; url: string } {
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge || "")) throw new Error("ブラウザの確認に失敗しました。");
  const state = random_();
  const redirect = config_("WEB_APP_URL");
  write_(`oauth:${hash_(state)}`, { challenge, expires: Date.now() + 600000, status: "waiting" }, 600);
  return {
    state,
    url: `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(config_("DISCORD_CLIENT_ID"))}&response_type=code&scope=identify%20email&redirect_uri=${encodeURIComponent(redirect)}&state=${encodeURIComponent(state)}&prompt=consent`,
  };
}

function callback_(params: { state?: string; error?: string; iss?: string; code?: string }): void {
  if (!/^[a-f0-9]{64}$/.test(params.state || "")) throw new Error("state");
  const key = `oauth:${hash_(params.state || "")}`;
  const pending = locked_(() => {
    const stored = read_(key) as PendingLogin | null;
    if (!stored || stored.status !== "waiting" || stored.expires < Date.now()) throw new Error("state");
    stored.status = "processing";
    write_(key, stored, 600);
    return stored;
  });
  if (params.error) {
    cache_().remove(key);
    throw new Error("denied");
  }
  if (params.iss && params.iss !== "https://discord.com") throw new Error("issuer");
  const response = UrlFetchApp.fetch("https://discord.com/api/oauth2/token", {
    method: "post",
    payload: {
      client_id: config_("DISCORD_CLIENT_ID"),
      client_secret: config_("DISCORD_CLIENT_SECRET"),
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: config_("WEB_APP_URL"),
    },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error("token exchange");
  const token = JSON.parse(response.getContentText()) as OAuthToken;
  try {
    if (!["identify", "email"].every((scope) => (token.scope || "").split(" ").includes(scope))) throw new Error("scope");
    const identity = UrlFetchApp.fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bearer ${token.access_token}` },
      muteHttpExceptions: true,
    });
    if (identity.getResponseCode() !== 200) throw new Error("identity");
    const user = JSON.parse(identity.getContentText()) as DiscordUser;
    if (!/^\d{15,22}$/.test(user.id || "")) throw new Error("id");
    if (user.verified !== true || typeof user.email !== "string" || !/^.+@.+\..+$/.test(user.email)) {
      pending.status = "failed";
      write_(key, pending, 600);
      throw new Error("verified email");
    }
    pending.user = {
      id: user.id || "",
      username: user.username,
      displayName: user.global_name || user.username,
      email: user.email,
    };
    pending.status = "ready";
    write_(key, pending, 600);
  } finally {
    try {
      UrlFetchApp.fetch("https://discord.com/api/oauth2/token/revoke", {
        method: "post",
        payload: {
          client_id: config_("DISCORD_CLIENT_ID"),
          client_secret: config_("DISCORD_CLIENT_SECRET"),
          token: token.access_token,
          token_type_hint: "access_token",
        },
        muteHttpExceptions: true,
      });
    } catch {
      // Revocation is best-effort after the identity result is stored.
    }
  }
}

function finishLogin(state: string, verifier: string): { pending: true } | { session: string; csrf: string; user: { id: string; username: string; displayName: string } } {
  return locked_(() => {
    if (!/^[a-f0-9]{64}$/.test(state || "") || !/^[a-f0-9]{64}$/.test(verifier || "")) {
      throw new Error("ログイン情報が無効です。");
    }
    const key = `oauth:${hash_(state)}`;
    const pending = read_(key) as PendingLogin | null;
    if (!pending || pending.expires < Date.now()) throw new Error("ログインの有効期限が切れました。");
    if (hash_(verifier) !== pending.challenge) throw new Error("ログインを開始したブラウザで操作してください。");
    if (pending.status === "failed") throw new Error("Discordでメールアドレスを認証してから、ログインしてください。");
    if (pending.status !== "ready") return { pending: true };
    const user = pending.user as SessionUser;
    cache_().remove(key);
    const session = random_();
    const csrf = random_();
    write_(`session:${hash_(session)}`, { user, csrf, expires: Date.now() + 7200000 }, 7200);
    return {
      session,
      csrf,
      user: { id: user.id, username: user.username, displayName: user.displayName },
    };
  });
}

function auth_(token: string, csrf: string): SessionRecord {
  if (!/^[a-f0-9]{64}$/.test(token || "")) throw new Error("Discordログインが必要です。");
  const session = read_(`session:${hash_(token)}`) as SessionRecord | null;
  if (!session || session.expires < Date.now() || session.csrf !== csrf) {
    throw new Error("ログインの有効期限が切れました。再ログインしてください。");
  }
  return session;
}

function getSubmission(token: string, csrf: string): { id: string } {
  const session = auth_(token, csrf);
  const id = random_();
  write_(`ticket:${hash_(id)}`, { uid: session.user.id, session: hash_(token) }, 7200);
  return { id };
}

function logout(token: string, csrf: string): true {
  auth_(token, csrf);
  cache_().remove(`session:${hash_(token)}`);
  return true;
}
