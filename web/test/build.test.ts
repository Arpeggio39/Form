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
  const manifest = await readFile(new URL("../dist/appsscript.json", import.meta.url), "utf8");
  assert.match(script, /function doGet/);
  assert.match(submission, /function submitEntry/);
  assert.doesNotMatch(script, /\b(?:import|export)\b/);
  assert.doesNotMatch(submission, /\b(?:import|export)\b/);
  assert.match(form, /const RETURN_STATE = '';/);
  assert.equal(JSON.parse(manifest).runtimeVersion, "V8");
});
