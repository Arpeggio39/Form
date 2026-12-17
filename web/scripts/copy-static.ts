import { cpSync } from "node:fs";

for (const name of ["Form.html", "Privacy.html", "appsscript.json"]) {
  cpSync(new URL(`../src/${name}`, import.meta.url), new URL(`../dist/${name}`, import.meta.url));
}
