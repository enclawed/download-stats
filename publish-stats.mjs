// Writes today's totals from data/summary.json into downloads.csv (path given
// as the first argument), the file enclawed.com reads: one row per day,
// numbers only; a later run the same day replaces that day's row.
import { readFileSync, writeFileSync } from "node:fs";

const HEADER = "date,enclawed_clones,enclawed_npm,enclawed_code_clones,enclawed_code_npm,omcp_clones,crowdcode_clones,crowdcode_npm";
const csv = process.argv[2];
if (!csv) throw new Error("usage: node publish-stats.mjs <downloads.csv>");

const s = JSON.parse(readFileSync(new URL("./data/summary.json", import.meta.url), "utf8"));
const n = (v) => {
  if (!Number.isInteger(v) || v < 0) throw new Error(`not a count: ${v}`);
  return v;
};
const today = new Date().toISOString().slice(0, 10);
const row = [today, n(s.clones), n(s.npmDownloads), n(s.enclawedCode.clones), n(s.enclawedCode.npmDownloads), n(s.omcpClones), n(s.crowdcode.clones), n(s.crowdcode.npmDownloads)].join(",");

// Rows written before a column existed get it empty (unknown), so every
// row has as many cells as the header.
const cols = HEADER.split(",").length;
const lines = readFileSync(csv, "utf8")
  .split("\n")
  .filter((l) => l && !l.startsWith("date,"))
  .map((l) => l + ",".repeat(Math.max(0, cols - l.split(",").length)));
const kept = lines.filter((l) => !l.startsWith(`${today},`));
writeFileSync(csv, [HEADER, ...kept, row].join("\n") + "\n");
console.log(row);
