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

test('Discord opens on the first click, attachments are editable and failed submissions can be retried', async () => {
  const form = await readFile(new URL('../src/Form.html', import.meta.url), 'utf8');
  const elements = new Map();
  const body = {};
  const makeElement = () => ({
    children: [],
    showModal() { this.open = true; },
    close() { this.open = false; },
    append(...children) {
      for (const child of children) child.parent = this;
      this.children.push(...children);
    },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
    addEventListener(event, handler) { this[event] = handler; },
    focus() { document.activeElement = this; },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  });
  const document = {
    body,
    activeElement: body,
    addEventListener() {},
    createElement: makeElement,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    },
  };
  const storage = new Map();
  let failSubmission;
  const url = 'https://discord.com/oauth2/authorize?state=mock-state';
  const context = vm.createContext({
    document, window: { addEventListener() {} }, sessionStorage: storage,
    crypto: globalThis.crypto, TextEncoder, btoa,
    setTimeout() {}, clearTimeout() {},
    google: { script: { run: {
      withSuccessHandler(resolve) { return {
        withFailureHandler(reject) { return { submitEntry() { failSubmission = reject; }, beginLogin(challenge) {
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

  const input = elements.get('files');
  const first = { name: 'first.txt', type: 'text/plain', size: 1 };
  const second = { name: 'second.txt', type: 'text/plain', size: 2 };
  input.files = [first];
  input.change();
  input.files = [second];
  input.change();
  const tiles = elements.get('fileTiles');
  assert.equal(tiles.children.length, 2);
  assert.equal(elements.get('fileCount').textContent, '選択済み 2 / 10');
  tiles.children[0].children[2].click();
  assert.equal(tiles.children.length, 1);
  assert.equal(tiles.children[0].children[1].textContent, 'second.txt');
  assert.equal(document.activeElement, tiles.children[0].children[2]);

  input.files = [{ name: 'large.txt', type: 'text/plain', size: 10 * 1024 * 1024 }];
  input.change();
  assert.equal(tiles.children.length, 1);
  assert.match(elements.get('error').textContent, /合計10 MB/);
  assert.equal(vm.runInContext('selectedFiles[0].file', context), second);

  vm.runInContext("clearAttachments(); session = { session: 'token', csrf: 'csrf' }; ticket = 'ticket';", context);
  const submission = elements.get('entry').submit({ preventDefault() {} });
  assert.equal(elements.get('loading').open, true);
  assert.equal(elements.get('loadingTitle').textContent, '送信中…');
  await new Promise(setImmediate);
  failSubmission(new Error('再試行してください'));
  await submission;
  assert.equal(elements.get('loading').open, false);
  assert.equal(document.activeElement, elements.get('error'));
  assert.equal(elements.get('send').disabled, false);
});

test('receipt email is sent once whether Discord DM succeeds or fails', async () => {
  const source = await readFile(new URL('../src/Receipt.gs', import.meta.url), 'utf8');
  for (const discordWorks of [true, false]) {
    const row = ['request', '123', '01', '完了', '{}', 'recipient@example.com', '未送信', '', '', '未送信'];
    const ledger = {
      getRange(_rowNumber, column, _rows, columns) {
        return {
          getValues: () => [row.slice(column - 1, column - 1 + columns)],
          setValue: value => { row[column - 1] = value; },
          setValues: ([values]) => { row.splice(column - 1, values.length, ...values); },
        };
      },
    };
    let mailCount = 0;
    let dmCount = 0;
    const context = vm.createContext({
      TITLE: 'HPイラスト募集',
      MailApp: { sendEmail(message) {
        assert.equal(message.to, 'recipient@example.com');
        mailCount++;
      } },
      SpreadsheetApp: { flush() {} },
      hash_: value => value,
    });
    vm.runInContext(source, context);
    context.relayDm_ = () => {
      dmCount++;
      if (!discordWorks) throw new Error('DM relay HTTP 502 / Discord 403 / code 50007');
      return { channelId: '123', messageId: '456' };
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const status = context.notifyReceipt_(ledger, 2);
      assert.equal(status.mailStatus, '送信済み');
      assert.equal(status.dmStatus, discordWorks ? '送信済み' : '送信不可');
    }
    assert.equal(mailCount, 1);
    assert.equal(dmCount, 1);
  }
});

test('Drive filenames use the credit and one-based attachment order', async () => {
  const source = await readFile(new URL('../src/Attachments.gs', import.meta.url), 'utf8');
  const stored = [];
  const context = vm.createContext({
    props_: () => ({ getProperty: () => 'folder' }),
    Utilities: { newBlob: (_bytes, _type, name) => ({ name }) },
    Drive: { Files: { create(metadata, blob) {
      assert.equal(metadata.name, blob.name);
      stored.push(metadata.name);
      return { id: metadata.id };
    } } },
  });
  vm.runInContext(source, context);
  context.saveIllustrationFiles_(['a', 'b', 'c'], [
    { name: 'original.PNG', type: 'image/png', bytes: [] },
    { name: 'other.jpg', type: 'image/jpeg', bytes: [] },
    { name: 'README', type: 'text/plain', bytes: [] },
  ], '花/音');
  assert.deepEqual(stored, ['花_音_(1).PNG', '花_音_(2).jpg', '花_音_(3)']);
});
