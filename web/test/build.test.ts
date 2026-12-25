import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("the Apps Script build keeps global functions and static files", async () => {
  await execFileAsync("npm", ["run", "build"], { cwd: new URL("..", import.meta.url) });
  const script = await readFile(new URL("../dist/コード.js", import.meta.url), "utf8");
  const submission = await readFile(new URL("../dist/Submission.js", import.meta.url), "utf8");
  const form = await readFile(new URL("../dist/Form.html", import.meta.url), "utf8");
  const formScript = await readFile(new URL("../dist/FormScript.html", import.meta.url), "utf8");
  const terms = await readFile(new URL("../dist/Terms.html", import.meta.url), "utf8");
  const manifest = await readFile(new URL("../dist/appsscript.json", import.meta.url), "utf8");
  assert.match(script, /function doGet/);
  assert.match(submission, /function submitEntry/);
  assert.doesNotMatch(script, /\b(?:import|export)\b/);
  assert.doesNotMatch(submission, /\b(?:import|export)\b/);
  assert.match(form, /include_\('FormScript'\)/);
  assert.match(formScript, /const RETURN_STATE = '';/);
  assert.match(terms, /利用規約/);
  assert.equal(JSON.parse(manifest).runtimeVersion, "V8");
});
