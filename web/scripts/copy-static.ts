import { cpSync } from "node:fs";

for (const name of [
  "Form.html",
  "FormStyles.html",
  "FormScript.html",
  "Privacy.html",
  "Terms.html",
  "LegalStyles.html",
  "appsscript.json",
]) {
  cpSync(new URL(`../src/${name}`, import.meta.url), new URL(`../dist/${name}`, import.meta.url));
}
