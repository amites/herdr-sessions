// node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  fromContract, desktopOnly, haystack, groupKey, isSearch, searchArgs, desktopUrl, desktopArgv, resumeTab, freshTab,
  resumeCommand, menuItems, detailFacts, formatCost, modelName, tildePath, getSummary, makeSummary, summaryFlow,
  blockPath, pathShown, shellWord, hostError, STR, SUMMARY_MODEL, DESKTOP_URL,
} from "../mods/sessions/logic.mjs";

const LOCAL = { machine: "m5", local: true, agent: "claude", id: "abc-1", path: "/srv/demo/t/abc-1.jsonl", cwd: "/srv/demo/api", branch: "feat/x", title: "Fix login", updated: 1000, turns: 4, snippet: null, desktop: null };
const REMOTE = { ...LOCAL, machine: "m1", local: false, agent: "codex", id: "r-2", cwd: "/srv/my app" };
const APP = { ...LOCAL, id: "abc-3", desktop: { id: "local_1234-abcd", title: "Fix login", archived: true, transcript: true } };
const APP_ONLY = { ...LOCAL, id: "abc-4", path: null, turns: null, desktop: { id: "local_9999", title: "Only there", archived: false, transcript: false } };

test("fromContract shapes a contract session into a row", () => {
  const r = fromContract(LOCAL);
  assert.equal(r.project, "api");
  assert.equal(r.mtime, 1000);
  assert.equal(r.local, true);
  assert.equal(r.path, LOCAL.path);
  assert.equal(r.turns, 4);
  assert.equal(r.live, false);
  assert.equal(fromContract({ ...LOCAL, title: "" , desktop: APP_ONLY.desktop }).title, "Only there");
  assert.equal(fromContract({ id: "x", cwd: "/a/.claude/worktrees/b" }).worktree, true);
  assert.equal(fromContract({ id: "x", cwd: "/a" }).title, STR.untitled);
});

test("desktop records: app-only, archived, tags in the filter text", () => {
  assert.equal(desktopOnly(fromContract(APP_ONLY)), true);
  assert.equal(desktopOnly(fromContract(APP)), false);
  assert.equal(desktopOnly(fromContract(LOCAL)), false);
  const h = haystack(fromContract(APP));
  assert.match(h, /\bapp\b/);
  assert.match(h, /archived/);
  assert.match(haystack(fromContract(REMOTE)), /\bm1\b/);
  assert.doesNotMatch(haystack(fromContract(LOCAL)), /\bm5\b/);
});

test("one folder on two machines is two groups", () => {
  assert.notEqual(groupKey(fromContract(LOCAL)), groupKey(fromContract({ ...REMOTE, cwd: LOCAL.cwd })));
  assert.equal(groupKey(fromContract(LOCAL)), "/srv/demo/api");
});

test("a / prefix asks for a full-text search", () => {
  assert.equal(isSearch("/redirect"), true);
  assert.equal(isSearch("  /x"), true);
  assert.equal(isSearch("login"), false);
  assert.deepEqual(searchArgs("/login  redirect"), ["search", "--json", "--", "login", "redirect"]);
  assert.deepEqual(searchArgs("plain words"), ["search", "--json", "--", "plain", "words"]);
  assert.deepEqual(searchArgs("/ --help x"), ["search", "--json", "--", "--help", "x"]);
  assert.equal(searchArgs("/  "), null);
});

test("desktop link: only app ids, only on macOS, as argv", () => {
  assert.equal(desktopUrl(APP), DESKTOP_URL + "local_1234-abcd");
  assert.equal(desktopUrl(LOCAL), null);
  assert.equal(desktopUrl({ desktop: { id: "local_x; rm -rf ~" } }), null);
  assert.deepEqual(desktopArgv(APP, "macos"), ["open", ["claude://code/continue?session=local_1234-abcd"]]);
  assert.equal(desktopArgv(APP, "linux"), null);
});

test("resume: local tab in the folder, remote over ssh, nothing for app-only", () => {
  assert.deepEqual(resumeTab(fromContract(LOCAL)), { name: "Fix login", folder: "/srv/demo/api", argv: ["claude", "--resume", "abc-1"] });
  assert.deepEqual(resumeTab(fromContract(REMOTE)), { name: "Fix login", argv: ["ssh", "-t", "--", "m1", "cd '/srv/my app' && codex --no-daemon resume r-2"] });
  assert.deepEqual(resumeTab(fromContract({ ...REMOTE, agent: "pi" })).argv[4], "cd '/srv/my app' && pi --session r-2");
  assert.equal(resumeTab(fromContract(APP_ONLY)), null);
  assert.equal(resumeTab(fromContract({ ...REMOTE, machine: "" })), null);
  assert.equal(resumeTab(fromContract({ ...REMOTE, target: "dev@m1.lan" })).argv[3], "dev@m1.lan");
  assert.equal(resumeTab(fromContract({ ...REMOTE, machine: "", target: "dev@m1.lan" })).argv[3], "dev@m1.lan");
  assert.equal(resumeCommand(fromContract(LOCAL)), "cd /srv/demo/api && claude --resume abc-1");
  assert.equal(resumeCommand(fromContract(REMOTE)), `ssh -t -- m1 'cd '\\''/srv/my app'\\'' && codex --no-daemon resume r-2'`);
  assert.equal(shellWord("it's"), `'it'\\''s'`);
});

test("ssh targets that ssh could read as options, or with spaces or control characters, are refused", () => {
  for (const bad of ["-oProxyCommand=evil", "-p", "host name", "host\tx", "host\nx", "h\x00", "h\x7f"]) {
    for (const s of [fromContract({ ...REMOTE, target: bad }), fromContract({ ...REMOTE, target: null, machine: bad })]) {
      assert.equal(resumeTab(s), null, bad);
      assert.match(hostError(s), /^Refused ssh target/);
      assert.equal(resumeCommand(s), null);
      const item = menuItems(s)[0];
      assert.equal(item.off, true);
      assert.match(item.value, /^Refused ssh target/);
    }
    const g = { project: "api", cwd: "/srv", local: false, machine: "m1", target: bad, items: [fromContract(REMOTE)] };
    assert.equal(freshTab(g), null);
  }
  assert.equal(hostError(fromContract({ ...REMOTE, machine: "" })), "No machine to connect to");
  assert.equal(hostError(fromContract(LOCAL)), null);
  assert.equal(hostError(fromContract({ ...REMOTE, target: "dev@m1-b.example" })), null);
});

test("new session in a group: local folder, or ssh for another machine", () => {
  const g = { project: "api", cwd: "/srv/demo/api", local: true, items: [fromContract(LOCAL)] };
  assert.deepEqual(freshTab(g), { name: "api", folder: "/srv/demo/api", argv: ["claude"] });
  assert.deepEqual(freshTab({ ...g, local: false, machine: "m1", items: [fromContract(REMOTE)] }).argv, ["ssh", "-t", "--", "m1", "cd /srv/demo/api && codex --no-daemon"]);
  assert.equal(freshTab({ ...g, local: false, machine: "m1", target: "dev@m1.lan", items: [fromContract(REMOTE)] }).argv[3], "dev@m1.lan");
});

test("right-click menu items", () => {
  const keys = (items) => items.map((i) => `${i.key}${i.off ? "-off" : ""}`);
  assert.deepEqual(keys(menuItems(fromContract(LOCAL), { platform: "macos" })), ["resume", "id", "command", "path", "folder"]);
  assert.deepEqual(keys(menuItems(fromContract(APP), { platform: "macos" })), ["resume", "app", "id", "command", "path", "folder"]);
  assert.deepEqual(keys(menuItems(fromContract(APP), { platform: "linux" })), ["resume", "app-off", "id", "command", "path", "folder"]);
  assert.deepEqual(keys(menuItems(fromContract(APP_ONLY), { platform: "macos" })), ["resume-off", "app", "id", "command-off", "path-off", "folder"]);
  assert.deepEqual(keys(menuItems(fromContract(LOCAL), { resume: false })), ["id", "command", "path", "folder"]);
  const cmd = menuItems(fromContract(REMOTE)).find((i) => i.key === "command");
  assert.match(cmd.copy, /^ssh -t -- m1 /);
  assert.equal(menuItems(fromContract(REMOTE))[0].value, "on m1");
});

test("details facts: only what is known, cost and models from the transcript", () => {
  const f = Object.fromEntries(detailFacts(fromContract(APP), { cost: 2.414, models: ["claude-opus-5-5", "gpt-x"], prs: [] }, "/srv/demo"));
  assert.equal(f.Folder, "~/api");
  assert.equal(f.Branch, "feat/x");
  assert.equal(f.Machine, "m5 (this computer)");
  assert.equal(f.Agent, "Claude");
  assert.equal(f.Turns, "4");
  assert.equal(f["Claude app"], "Fix login (archived)");
  assert.equal(f.Cost, "$2.41 at API rates");
  assert.equal(f.Models, "Opus 5.5, gpt-x");
  assert.equal(f["Session ID"], "abc-3");
  const g = Object.fromEntries(detailFacts(fromContract({ ...REMOTE, branch: "HEAD", turns: null }), null, "/srv/demo"));
  assert.equal(g.Machine, "m1");
  assert.equal(g.Branch, undefined);
  assert.equal(g.Turns, undefined);
  assert.equal(g.Cost, undefined);
  assert.equal(formatCost(0.001), "<$0.01");
  assert.equal(formatCost(-1), null);
  assert.equal(modelName("claude-haiku-5-5"), "Haiku 5.5");
  assert.equal(tildePath("/srv/demox", "/srv/demo"), "/srv/demox");
});

// A fake exec: answers by the first words of the call, records every call.
function fakeExec(answers) {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push([cmd, ...args]);
    const line = [cmd, ...args].join(" ");
    for (const [prefix, r] of answers) if (line.startsWith(prefix)) return { code: 0, stdout: "", stderr: "", ...r };
    throw new Error(`unexpected: ${line}`);
  };
  return { exec, calls };
}
const OPTS = { bin: "hss", node: "node", script: "index.js" };
const S = fromContract(LOCAL);

test("summary: a cached one is shown and nothing is made", async () => {
  const { exec, calls } = fakeExec([["hss summary get --json m5 claude abc-1", { stdout: JSON.stringify({ summary: "Old one", model: "m" }) }]]);
  const steps = [];
  const r = await summaryFlow(exec, S, { ...OPTS, onStep: (k) => steps.push(k) });
  assert.equal(r.summary, "Old one");
  assert.equal(calls.length, 1);
  assert.deepEqual(steps, ["checking"]);
});

test("summary: none cached, so text, claude -p with Haiku, then put", async () => {
  const { exec, calls } = fakeExec([
    ["hss summary get", { stdout: "null" }],
    ["hss summary text", { stdout: "user: hi\nassistant: hello" }],
    ["node index.js feed user: hi", { stdout: "A short summary.\n" }],
    ["node index.js feed A short summary.", {}],
  ]);
  const steps = [];
  const r = await summaryFlow(exec, S, { ...OPTS, onStep: (k) => steps.push(k) });
  assert.equal(r.summary, "A short summary.");
  assert.equal(r.model, SUMMARY_MODEL);
  assert.equal(r.error, undefined);
  assert.deepEqual(steps, ["checking", "reading", "summarizing", "saving"]);
  const claude = calls[2];
  assert.deepEqual(claude.slice(4, 8), ["claude", "-p", "--model", "claude-haiku-5-5"]);
  assert.ok(claude.includes("--no-session-persistence"));
  assert.deepEqual(calls[3].slice(4), ["hss", "summary", "put", "m5", "claude", "abc-1", "--model", "claude-haiku-5-5"]);
});

test("summary: errors say which step failed; a failed save keeps the summary", async () => {
  const failClaude = fakeExec([["hss summary text", { stdout: "x" }], ["node", { code: 1, stderr: "Not logged in" }]]);
  await assert.rejects(makeSummary(failClaude.exec, S, OPTS), /claude could not summarize: Not logged in/);
  const empty = fakeExec([["hss summary text", { stdout: "  " }]]);
  await assert.rejects(makeSummary(empty.exec, S, OPTS), /Nothing was said/);
  const badGet = fakeExec([["hss summary get", { code: 2, stderr: "index locked" }]]);
  await assert.rejects(getSummary(badGet.exec, S, OPTS), /index locked/);
  const failPut = fakeExec([["hss summary text", { stdout: "x" }], ["node index.js feed x", { stdout: "Sum" }], ["node index.js feed Sum", { code: 1, stderr: "unknown session" }]]);
  const r = await makeSummary(failPut.exec, S, OPTS);
  assert.equal(r.summary, "Sum");
  assert.match(r.error, /Not saved: unknown session/);
});

test("summary: none without the binary or for an app-only record", async () => {
  const { exec, calls } = fakeExec([]);
  assert.equal(await summaryFlow(exec, S, { ...OPTS, bin: null }), null);
  assert.equal(await summaryFlow(exec, fromContract(APP_ONLY), OPTS), null);
  assert.equal(calls.length, 0);
});

test("docked: finds its block and whether it is on screen", () => {
  const root = { type: "row", children: [
    { type: "stack", id: "panel-body", active: "files", children: [
      { type: "block", id: "files", content: { mod: "files" } },
      { type: "block", id: "my-sessions", content: { mod: "sessions" } },
    ] },
  ] };
  const path = blockPath(root, "sessions");
  assert.equal(path.at(-1).id, "my-sessions");
  assert.equal(pathShown(path), false);
  root.children[0].active = "my-sessions";
  assert.equal(pathShown(blockPath(root, "sessions")), true);
  root.hidden = true;
  assert.equal(pathShown(blockPath(root, "sessions")), false);
  assert.equal(blockPath(root, "sessions", "nope"), null);
  assert.equal(pathShown(null), true); // a popup or a tab pane: always shown
});
