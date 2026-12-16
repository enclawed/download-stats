// Daily download collector for the enclawed account's public repositories.
// GitHub keeps clone counts for 14 days only, so each run saves them into
// data/history.json before they age out; npm keeps its download counts, which
// are refreshed in full each run. Numbers only.
//
// Rows are {day, source, metric, value}; a later run overwrites a day it
// already has (the newest count for a day is the most complete one).
import { readFileSync, writeFileSync } from "node:fs";

// Every public, unarchived repository of the account is tracked, so a repo
// made public later is picked up without editing this file. A repo the token
// cannot read is reported as a warning and skipped; the run fails only when
// enclawed-oss itself (the number enclawed.com shows) cannot be read.
const OWNER = "enclawed";
const CORE = "enclawed/enclawed-oss";
const NPM = [
  { name: "enclawed", since: "2026-05-15" },
  { name: "enclawed-code", since: "2026-11-20" },
  { name: "enclawed-crowdcode", since: "2026-12-03" },
];
const FILE = new URL("./data/history.json", import.meta.url);
const token = process.env.TRAFFIC_TOKEN;
if (!token) throw new Error("TRAFFIC_TOKEN is not set");

const history = JSON.parse(readFileSync(FILE, "utf8"));
const rows = new Map(history.rows.map((r) => [`${r.day}|${r.source}|${r.metric}`, r]));
const put = (day, source, metric, value) => rows.set(`${day}|${source}|${metric}`, { day, source, metric, value });

async function get(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const gh = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" };
const repos = [];
for (let page = 1; ; page++) {
  const list = await get(`https://api.github.com/users/${OWNER}/repos?type=owner&per_page=100&page=${page}`, gh);
  repos.push(...list.filter((r) => !r.private && !r.archived).map((r) => r.full_name));
  if (list.length < 100) break;
}
repos.sort();

const tracked = [];
const missing = [];
for (const repo of repos) {
  try {
    const counts = {};
    for (const kind of ["clones"]) {
      counts[kind] = await get(`https://api.github.com/repos/${repo}/traffic/${kind}`, gh);
    }
    for (const [kind, d] of Object.entries(counts)) {
      for (const e of d[kind]) {
        const day = e.timestamp.slice(0, 10);
        put(day, `github:${repo}`, kind, e.count);
      }
    }
    tracked.push(repo);
  } catch (err) {
    missing.push(repo);
    console.log(`::warning::${repo} skipped (give the token Administration: Read-only on it): ${err.message}`);
  }
}
if (!tracked.includes(CORE)) throw new Error(`${CORE} could not be read; is TRAFFIC_TOKEN valid?`);

const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
// npm counts a day once it is over: a package tracked from today has no full day
// yet (npm refuses a range that ends before it starts). Only enclawed's own count
// (the number enclawed.com shows) fails the run; another package is a warning.
for (const pkg of NPM) {
  if (pkg.since > yesterday) continue;
  try {
    const d = await get(`https://api.npmjs.org/downloads/range/${pkg.since}:${yesterday}/${pkg.name}`);
    for (const e of d.downloads) put(e.day, `npm:${pkg.name}`, "downloads", e.downloads);
  } catch (err) {
    if (pkg.name === "enclawed") throw err;
    console.log(`::warning::npm ${pkg.name} skipped: ${err.message}`);
  }
}

history.rows = [...rows.values()].sort(
  (a, b) => a.day.localeCompare(b.day) || a.source.localeCompare(b.source) || a.metric.localeCompare(b.metric),
);
history.updated = new Date().toISOString();
writeFileSync(FILE, JSON.stringify(history, null, 1) + "\n");

// The totals enclawed.com shows, in one small file it reads.
const total = (source, metric) =>
  history.rows.filter((r) => r.source === source && r.metric === metric).reduce((n, r) => n + r.value, 0);
// Counts from before tracking (or that GitHub never recorded), per source.
const baseOf = (source, metric) => history.baselines.filter((b) => b.source === source && b.metric === metric).reduce((n, b) => n + b.value, 0);
const base = baseOf(`github:${CORE}`, "clones");
const summary = {
  updated: history.updated,
  since: "2026-05",
  clones: base + total(`github:${CORE}`, "clones"),
  npmDownloads: total("npm:enclawed", "downloads"),
  enclawedCode: {
    npmDownloads: total("npm:enclawed-code", "downloads"),
    clones: total("github:enclawed/enclawed-code", "clones"),
  },
  harnessClones: total("github:enclawed/hpc-agentic-swarm-reproduction", "clones"),
  // CrowdCode™ (enclawed.com/crowdcode): npm installs (the installer installs from npm too)
  // and clones of its public repository.
  crowdcode: {
    npmDownloads: total("npm:enclawed-crowdcode", "downloads"),
    clones: total("github:enclawed/crowdcode", "clones"),
  },
  // omcp is an Enclawed open project too; its clones join the homepage total.
  omcpClones: baseOf("github:enclawed/omcp", "clones") + total("github:enclawed/omcp", "clones"),
  repos: Object.fromEntries(
    tracked.map((repo) => [
      repo,
      { clones: total(`github:${repo}`, "clones") },
    ]),
  ),
  notTracked: missing,
};
writeFileSync(new URL("./data/summary.json", import.meta.url), JSON.stringify(summary, null, 1) + "\n");
console.log(`${history.rows.length} rows, updated ${history.updated}`, summary);
