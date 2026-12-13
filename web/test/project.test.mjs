import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

test('Apps Script files load together and render the browser script', async () => {
  const directory = new URL('../src/', import.meta.url);
  const form = await readFile(new URL('Form.html', directory), 'utf8');
  const context = vm.createContext({
    HtmlService: {
      createHtmlOutputFromFile(name) {
        assert.equal(name, 'Form');
        return { getContent: () => form };
      },
      createHtmlOutput(html) {
        return {
          setTitle(title) {
            assert.equal(title, 'HPイラスト募集');
            return this;
          },
          addMetaTag() { return html; },
        };
      },
    },
  });
  for (const file of await readdir(directory)) {
    if (!file.endsWith('.gs')) continue;
    vm.runInContext(await readFile(new URL(file, directory), 'utf8'), context, { filename: file });
  }
  assert.equal(typeof context.doGet, 'function');
  assert.equal(typeof context.submitEntry, 'function');
  const html = context.doGet();
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /連携する/);
  assert.match(html, /クレジット/);
  assert.match(html, /type="file"[^>]*\bmultiple\b/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script);
  new vm.Script(script[1]);
});

test('Discord is prepared on load and opens via the first click', async () => {
  const form = await readFile(new URL('../src/Form.html', import.meta.url), 'utf8');
  const elements = new Map();
  const body = {};
  const document = {
    body,
    activeElement: body,
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          addEventListener(event, handler) { this[event] = handler; },
          focus() { document.activeElement = this; },
          removeAttribute(name) { delete this[name]; },
        });
      }
      return elements.get(id);
    },
  };
  const storage = new Map();
  const url = 'https://discord.com/oauth2/authorize?state=mock-state';
  const context = vm.createContext({
    document, window: { addEventListener() {} }, sessionStorage: storage,
    crypto: globalThis.crypto, TextEncoder, btoa,
    setTimeout() {}, clearTimeout() {},
    google: { script: { run: {
      withSuccessHandler(resolve) { return {
        withFailureHandler() { return { beginLogin(challenge) {
          assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
          resolve({ state: 'mock-state', url });
        } }; },
      }; },
    } } },
  });
  storage.setItem = storage.set.bind(storage);

  assert.match(form, /<a id="loginLink"[^>]*target="_top"[^>]*>連携する<\/a>/);
  await vm.runInContext(form.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  assert.equal(elements.get('prepare').hidden, true);
  assert.equal(elements.get('loginLink').hidden, false);
  assert.equal(elements.get('loginLink').href, url);
  assert.equal(document.activeElement, body);
  assert.equal(JSON.parse(storage.get('arpeggio.oauth.pending.v1')).state, 'mock-state');
  elements.get('loginLink').click({ preventDefault: () => assert.fail('First click was blocked') });
});
