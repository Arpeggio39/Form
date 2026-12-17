var TITLE = "HPイラスト募集";
var MAX_FILES = 10;
var MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function props_(): ScriptProperties {
  return PropertiesService.getScriptProperties();
}

function hash_(value: string): string {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)).replace(/=+$/, "");
}

function random_(): string {
  return Utilities.computeHmacSha256Signature(
    Utilities.getUuid() + Utilities.getUuid(),
    config_("DISCORD_CLIENT_SECRET"),
  ).map((byte) => (`0${((byte + 256) % 256).toString(16)}`).slice(-2)).join("");
}

function locked_<T>(fn: () => T): T {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function config_(key: string): string {
  const value = props_().getProperty(key);
  if (!value) throw new Error("管理者による設定が完了していません。");
  return value;
}

function cache_(): ScriptCache {
  return CacheService.getScriptCache();
}

function read_(key: string): unknown {
  const value = cache_().get(key);
  return value ? JSON.parse(value) as unknown : null;
}

function write_(key: string, value: unknown, ttl: number): void {
  cache_().put(key, JSON.stringify(value), ttl);
}

function doGet(event?: { parameter?: Record<string, string> }): HtmlOutput {
  const params = (event && event.parameter) || {};
  if (params.view === "privacy") {
    return HtmlService.createHtmlOutputFromFile("Privacy").setTitle("個人情報の取り扱い")
      .addMetaTag("viewport", "width=device-width, initial-scale=1");
  }
  let html = HtmlService.createHtmlOutputFromFile("Form").getContent();
  if (params.code || params.error) {
    try {
      callback_(params);
      html = html.replace("const RETURN_STATE = '';", `const RETURN_STATE = ${JSON.stringify(params.state)};`);
    } catch {
      html = html.replace("const RETURN_ERROR = '';", "const RETURN_ERROR = '認証できませんでした。もう一度ログインしてください。';");
    }
  }
  return HtmlService.createHtmlOutput(html).setTitle(TITLE)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}
