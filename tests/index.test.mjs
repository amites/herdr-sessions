// node --test tests/*.test.mjs : index.js modes and the summary flow against the fixture binaries.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fromContract, summaryFlow, searchArgs, SUMMARY_MODEL } from "../mods/sessions/logic.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "mods", "sessions", "index.js");
const FIXTURES = join(HERE, "fixtures");
const BIN = "herdr-sessionsearch";
const tmp = mkdtempSync(join(tmpdir(), "sessions-test-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

// Like herdr's exec: resolves {code, stdout, stderr}, rejects when the program can't start.
// The fixtures come first on the PATH, so `claude` and `herdr-sessionsearch` are the stubs.
function exec(cmd, args, opts = {}, env = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd === "node" ? process.execPath : cmd, args, { cwd: opts.cwd, env: { ...process.env, PATH: `${FIXTURES}:${process.env.PATH}`, ...env } }, (err, stdout, stderr) => {
      if (err && typeof err.code !== "number") return reject(err);
      resolve({ code: err ? err.code : 0, stdout, stderr });
    });
  });
}

test("facts: last cost record and the pull requests of a transcript", async () => {
  const file = join(tmp, "t.jsonl");
  const lines = [
    { type: "user", message: { content: "hi" } },
    { type: "cost-state", totalCostUSD: 1, modelUsage: { "claude-opus-5-5": {} } },
    { type: "pr-link", prNumber: 7, prUrl: "https://example.com/demo/pull/7", prRepository: "demo/app" },
    { type: "pr-link", prNumber: 7, prUrl: "https://example.com/demo/pull/7", prRepository: "demo/app" },
    { type: "pr-link", prNumber: 8, prUrl: "javascript:alert(1)" },
    { type: "cost-state", totalCostUSD: 2.5, totalDuration: 60000, modelUsage: { "claude-opus-5-5": {}, "claude-haiku-5-5": {} } },
  ];
  // Pad past one read chunk so a record crosses the boundary.
  writeFileSync(file, [JSON.stringify({ type: "x", pad: "a".repeat(1024 * 1024 - 20) }), ...lines.map((l) => JSON.stringify(l))].join("\n"));
  const r = await exec("node", [SCRIPT, "facts", file]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    cost: 2.5, duration: 60000, models: ["claude-haiku-5-5", "claude-opus-5-5"],
    prs: [{ number: 7, url: "https://example.com/demo/pull/7", repo: "demo/app" }],
  });
  assert.notEqual((await exec("node", [SCRIPT, "facts", join(tmp, "x.txt")])).code, 0);
});

test("feed: pipes text into a command and passes its exit code", async () => {
  const ok = await exec("node", [SCRIPT, "feed", "hello", "claude", "-p"]);
  assert.equal(ok.stdout, "Stub summary of 5 characters.\n");
  const bad = await exec("node", [SCRIPT, "feed", "hello", "claude"], {}, { FIXTURE_FAIL: "1" });
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /Not logged in/);
  assert.equal((await exec("node", [SCRIPT, "feed", "x", "no-such-program-here"])).code, 127);
});

test("the fixture binary lists and searches contract-shaped sessions", async () => {
  const rows = JSON.parse((await exec(BIN, ["list", "--json"])).stdout).map(fromContract);
  assert.equal(rows.length, 4);
  assert.ok(rows.some((s) => s.local === false && s.machine === "m1"));
  assert.ok(rows.some((s) => s.desktop?.archived));
  const hits = JSON.parse((await exec(BIN, searchArgs("/login"))).stdout).map(fromContract);
  assert.equal(hits.length, 1);
  assert.match(hits[0].snippet, /login/);
});

test("summary flow end to end with the stubs: made once, then read back", async () => {
  const store = join(tmp, "store.json"), argsFile = join(tmp, "args.json");
  const env = { FIXTURE_STORE: store, FIXTURE_ARGS: argsFile };
  const run = (c, a, o) => exec(c, a, o, env);
  const s = fromContract(JSON.parse((await exec(BIN, ["list", "--json"])).stdout)[0]);
  const opts = { bin: BIN, node: "node", script: SCRIPT, cwd: tmp };
  const made = await summaryFlow(run, s, opts);
  assert.match(made.summary, /^Stub summary of \d+ characters\.$/);
  assert.equal(made.error, undefined);
  assert.ok(JSON.parse(readFileSync(argsFile, "utf8")).includes(SUMMARY_MODEL));
  const again = await summaryFlow(run, s, { ...opts, onStep: (k) => assert.equal(k, "checking") });
  assert.equal(again.summary.trim(), made.summary);
  assert.equal(again.model, SUMMARY_MODEL);
});
