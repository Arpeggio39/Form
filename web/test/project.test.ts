import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { createHmac } from "node:crypto";
import test from "node:test";
import vm from "node:vm";

function load(source: string, context: vm.Context, filename: string): void {
  vm.runInContext(stripTypeScriptTypes(source), context, { filename });
}

async function readServer(name: string): Promise<string> {
  return readFile(new URL(`../src/${name}`, import.meta.url), "utf8");
}

async function loadServer(context: vm.Context, names?: readonly string[]): Promise<void> {
  const directory = new URL("../src/", import.meta.url);
  const files = names ?? (await readdir(directory)).filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"));
  for (const file of files) load(await readFile(new URL(file, directory), "utf8"), context, file);
}

test("Apps Script files load together and render the browser script", async () => {
  const directory = new URL("../src/", import.meta.url);
  const pages = Object.fromEntries(await Promise.all(
    (await readdir(directory)).filter((name) => name.endsWith(".html")).map(async (name) => [
      name.replace(/\.html$/, ""),
      await readFile(new URL(name, directory), "utf8"),
    ]),
  ));
  const context = vm.createContext({
    HtmlService: {
      createHtmlOutputFromFile(name: string) {
        assert.ok(pages[name]);
        return { getContent: () => pages[name] };
      },
      createTemplateFromFile(name: string) {
        assert.ok(pages[name]);
        return {
          evaluate() {
            const html = pages[name].replace(/<\?!=\s*include_\('([^']+)'\);\s*\?>/g, (_match: string, file: string) => {
              assert.ok(pages[file]);
              return pages[file];
            });
            return { getContent: () => html };
          },
        };
      },
      createHtmlOutput(html: string) {
        return {
          html,
          setTitle() { return this; },
          addMetaTag() { return this.html; },
        };
      },
    },
    ScriptApp: {
      getService() {
        return { getUrl: () => "https://script.google.com/macros/s/example/exec" };
      },
    },
  });
  await loadServer(context);
  const loaded = context as vm.Context & {
    doGet: (event?: { parameter?: Record<string, string> }) => string;
    submitEntry: unknown;
  };
  assert.equal(typeof loaded.doGet, "function");
  assert.equal(typeof loaded.submitEntry, "function");
  const html = loaded.doGet();
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /連携する/);
  assert.match(html, /クレジット/);
  assert.match(html, /type="file"[^>]*\bmultiple\b/);
  assert.match(html, /view=privacy/);
  assert.match(html, /view=terms/);
  assert.doesNotMatch(html, /__APP_URL__/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script);
  new vm.Script(script[1] ?? "");

  const privacy = loaded.doGet({ parameter: { view: "privacy" } });
  assert.match(privacy, /プライバシーポリシー/);
  assert.match(privacy, /削除/);
  assert.doesNotMatch(privacy, /__APP_URL__/);

  const terms = loaded.doGet({ parameter: { view: "terms" } });
  assert.match(terms, /利用規約/);
  assert.match(terms, /view=privacy/);
  assert.doesNotMatch(terms, /__APP_URL__/);
});

test("Discord opens on the first click, attachments are editable and failed submissions can be retried", async () => {
  const form = await readServer("Form.html");
  const formScript = await readServer("FormScript.html");
  const elements = new Map<string, ReturnType<typeof makeElement>>();
  const body: { children?: unknown[] } = {};
  function makeElement() {
    return {
      children: [] as { parent?: { children: unknown[] }; children: { textContent?: string }[] }[],
      open: false,
      hidden: undefined as boolean | undefined,
      href: undefined as string | undefined,
      textContent: "",
      disabled: false,
      parent: undefined as { children: unknown[] } | undefined,
      files: [] as { name: string; type: string; size: number }[],
      showModal(this: { open: boolean }) { this.open = true; },
      close(this: { open: boolean }) { this.open = false; },
      append(this: { children: { parent?: unknown }[] }, ...children: { parent?: unknown }[]) {
        for (const child of children) child.parent = this;
        this.children.push(...children);
      },
      remove(this: { parent?: { children: unknown[] } }) {
        const parent = this.parent;
        if (!parent) return;
        parent.children.splice(parent.children.indexOf(this), 1);
      },
      addEventListener(this: Record<string, unknown>, event: string, handler: unknown) { this[event] = handler; },
      focus(this: object) { document.activeElement = this; },
      setAttribute(this: Record<string, unknown>, name: string, value: unknown) { this[name] = value; },
      removeAttribute(this: Record<string, unknown>, name: string) { delete this[name]; },
    };
  }
  const document = {
    body,
    activeElement: body as object,
    addEventListener() {},
    createElement: makeElement,
    getElementById(id: string) {
      const existing = elements.get(id);
      if (existing) return existing;
      const created = makeElement();
      elements.set(id, created);
      return created;
    },
  };
  const storage = new Map<string, string>() as Map<string, string> & {
    setItem: (key: string, value: string) => Map<string, string>;
  };
  let failSubmission: (error: Error) => void = () => {};
  const url = "https://discord.com/oauth2/authorize?state=mock-state";
  const context = vm.createContext({
    document, window: { addEventListener() {} }, sessionStorage: storage,
    crypto: globalThis.crypto, TextEncoder, btoa,
    setTimeout() {}, clearTimeout() {},
    google: { script: { run: {
      withSuccessHandler(resolve: (value: unknown) => void) { return {
        withFailureHandler(reject: (error: Error) => void) { return { submitEntry() { failSubmission = reject; }, beginLogin(challenge: string) {
          assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
          resolve({ state: "mock-state", url });
        } }; },
      }; },
    } } },
  });
  storage.setItem = storage.set.bind(storage);

  assert.match(form, /<a id="loginLink"[^>]*target="_top"[^>]*>連携する<\/a>/);
  const script = formScript.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script?.[1]);
  await vm.runInContext(script[1], context);
  assert.equal(elements.get("prepare")?.hidden, true);
  assert.equal(elements.get("loginLink")?.hidden, false);
  assert.equal(elements.get("loginLink")?.href, url);
  assert.equal(document.activeElement, body);
  assert.equal(JSON.parse(storage.get("arpeggio.oauth.pending.v1") ?? "").state, "mock-state");
  (elements.get("loginLink") as unknown as { click: (event: { preventDefault: () => void }) => void }).click({
    preventDefault: () => assert.fail("First click was blocked"),
  });

  const input = elements.get("files");
  assert.ok(input);
  const first = { name: "first.txt", type: "text/plain", size: 1 };
  const second = { name: "second.txt", type: "text/plain", size: 2 };
  input.files = [first];
  (input as { change?: () => void }).change?.();
  input.files = [second];
  (input as { change?: () => void }).change?.();
  const tiles = elements.get("fileTiles");
  assert.ok(tiles);
  assert.equal(tiles.children.length, 2);
  assert.equal(elements.get("fileCount")?.textContent, "選択済み 2 / 10");
  const remove = tiles.children[0]?.children[2] as { click?: () => void } | undefined;
  remove?.click?.();
  assert.equal(tiles.children.length, 1);
  assert.equal(tiles.children[0]?.children[1]?.textContent, "second.txt");
  assert.equal(document.activeElement, tiles.children[0]?.children[2]);

  input.files = [{ name: "large.txt", type: "text/plain", size: 10 * 1024 * 1024 }];
  (input as { change?: () => void }).change?.();
  assert.equal(tiles.children.length, 1);
  assert.match(elements.get("error")?.textContent ?? "", /合計10 MB/);
  assert.equal(vm.runInContext("selectedFiles[0].file", context), second);

  vm.runInContext("clearAttachments(); session = { session: 'token', csrf: 'csrf' }; ticket = 'ticket';", context);
  const submission = (elements.get("entry") as unknown as { submit: (event: { preventDefault: () => void }) => Promise<void> }).submit({ preventDefault() {} });
  assert.equal(elements.get("loading")?.open, true);
  assert.equal(elements.get("loadingTitle")?.textContent, "送信中…");
  await new Promise((resolve) => { setImmediate(resolve); });
  failSubmission(new Error("再試行してください"));
  await submission;
  assert.equal(elements.get("loading")?.open, false);
  assert.equal(document.activeElement, elements.get("error"));
  assert.equal(elements.get("send")?.disabled, false);
});

test("receipt email is sent once whether Discord DM succeeds or fails", async () => {
  const source = await readServer("Receipt.ts");
  for (const discordWorks of [true, false]) {
    const row = ["request", "123", "01", "完了", "{}", "recipient@example.com", "未送信", "", "", "未送信"];
    const ledger = {
      getRange(_rowNumber: number, column: number, _rows?: number, columns = 1) {
        return {
          getValues: () => [row.slice(column - 1, column - 1 + columns)],
          setValue: (value: unknown) => { row[column - 1] = String(value); },
          setValues: ([values]: unknown[][]) => {
            const next = values ?? [];
            row.splice(column - 1, next.length, ...next.map((value) => String(value)));
          },
        };
      },
    };
    let mailCount = 0;
    let dmCount = 0;
    const context = vm.createContext({
      TITLE: "HPイラスト募集",
      MailApp: { sendEmail(message: { to: string }) {
        assert.equal(message.to, "recipient@example.com");
        mailCount += 1;
      } },
      SpreadsheetApp: { flush() {} },
      hash_: (value: string) => value,
    });
    load(source, context, "Receipt.ts");
    const loaded = context as vm.Context & {
      relayDm_: () => { channelId: string; messageId: string };
      notifyReceipt_: (ledger: unknown, index: number) => { mailStatus: string; dmStatus: string };
    };
    loaded.relayDm_ = () => {
      dmCount += 1;
      if (!discordWorks) throw new Error("DM relay HTTP 502 / Discord 403 / code 50007");
      return { channelId: "123", messageId: "456" };
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const status = loaded.notifyReceipt_(ledger, 2);
      assert.equal(status.mailStatus, "送信済み");
      assert.equal(status.dmStatus, discordWorks ? "送信済み" : "送信不可");
    }
    assert.equal(mailCount, 1);
    assert.equal(dmCount, 1);
  }
});

test("Drive filenames use the credit and one-based attachment order", async () => {
  const source = await readServer("Attachments.ts");
  const stored: string[] = [];
  const context = vm.createContext({
    props_: () => ({ getProperty: () => "folder" }),
    Utilities: { newBlob: (_bytes: number[], _type: string, name: string) => ({ name }) },
    Drive: { Files: { create(metadata: { name: string; id?: string }, blob: { name: string }) {
      assert.equal(metadata.name, blob.name);
      stored.push(metadata.name);
      return { id: metadata.id };
    } } },
  });
  load(source, context, "Attachments.ts");
  const loaded = context as vm.Context & {
    saveIllustrationFiles_: (ids: string[], files: { name: string; type: string; bytes: number[] }[], credit: string) => void;
  };
  loaded.saveIllustrationFiles_(["a", "b", "c"], [
    { name: "original.PNG", type: "image/png", bytes: [] },
    { name: "other.jpg", type: "image/jpeg", bytes: [] },
    { name: "README", type: "text/plain", bytes: [] },
  ], "花/音");
  assert.deepEqual(stored, ["花_音_1.PNG", "花_音_2.jpg", "花_音_3"]);
});

test("credit is trimmed and spreadsheet formulas are escaped", async () => {
  const context = vm.createContext({});
  load(await readServer("Submission.ts"), context, "Submission.ts");
  const loaded = context as vm.Context & { credit_: (value: unknown) => string; cell_: (value: string) => string };
  assert.equal(loaded.credit_("  花 音  "), "花 音");
  assert.throws(() => loaded.credit_("   "), /200文字/);
  assert.throws(() => loaded.credit_(`a${"あ".repeat(200)}`), /200文字/);
  assert.throws(() => loaded.credit_("line\nbreak"), /200文字/);
  assert.equal(loaded.cell_("=HYPERLINK()"), "'=HYPERLINK()");
  assert.equal(loaded.cell_("普通の名前"), "普通の名前");
});

test("Discord login starts only for a browser challenge and returns the authorize URL", async () => {
  const properties = new Map<string, string>([
    ["DISCORD_CLIENT_ID", "99887766"],
    ["DISCORD_CLIENT_SECRET", "client-secret"],
    ["WEB_APP_URL", "https://script.google.com/macros/s/app/exec"],
  ]);
  const cache = new Map<string, string>();
  let uuids = 0;
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key: string) => properties.get(key) ?? null,
      setProperty: (key: string, value: string) => { properties.set(key, value); },
    }) },
    CacheService: { getScriptCache: () => ({
      get: (key: string) => cache.get(key) ?? null,
      put: (key: string, value: string) => { cache.set(key, value); },
      remove: (key: string) => { cache.delete(key); },
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" },
      computeDigest: (_algorithm: string, value: string) => [...Buffer.from(value)],
      base64EncodeWebSafe: (data: number[]) => Buffer.from(data).toString("base64url"),
      computeHmacSha256Signature: (value: string, key: string) => [...createHmac("sha256", key).update(value).digest()],
      getUuid: () => `uuid-${uuids += 1}`,
    },
  });
  await loadServer(context, ["コード.ts", "DiscordAuth.ts"]);
  const loaded = context as vm.Context & { beginLogin: (challenge: string) => { state: string; url: string } };
  assert.throws(() => loaded.beginLogin("short"), /ブラウザの確認/);
  const challenge = "a".repeat(43);
  const started = loaded.beginLogin(challenge);
  assert.match(started.state, /^[a-f0-9]{64}$/);
  const authorize = new URL(started.url);
  assert.equal(authorize.origin + authorize.pathname, "https://discord.com/oauth2/authorize");
  assert.equal(authorize.searchParams.get("client_id"), "99887766");
  assert.equal(authorize.searchParams.get("scope"), "identify email");
  assert.equal(authorize.searchParams.get("redirect_uri"), "https://script.google.com/macros/s/app/exec");
  assert.equal(authorize.searchParams.get("state"), started.state);
  assert.equal(authorize.searchParams.get("prompt"), "consent");
  const pending = JSON.parse([...cache.values()][0] ?? "") as { challenge: string; status: string };
  assert.equal(pending.challenge, challenge);
  assert.equal(pending.status, "waiting");
});
