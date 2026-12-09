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
