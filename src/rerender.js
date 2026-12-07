// Re-render memo.md / memo.html from a saved data.json (no API calls).
// Usage: node src/rerender.js out/JUP
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderMemo, renderHtml } from "./memo.js";
const dir = process.argv[2];
const raw = JSON.parse(readFileSync(join(dir, "data.json"), "utf8"));
const entries = raw.prov;
raw.prov = { entries, byLabel: (l) => entries.filter((e) => e.label === l && e.ok).at(-1) };
const md = renderMemo(raw);
writeFileSync(join(dir, "memo.md"), md);
writeFileSync(join(dir, "memo.html"), renderHtml(raw, md));
console.log("re-rendered", dir);
