// Lists agent sessions (Claude Code, Codex, Antigravity) by reading what each CLI already keeps on
// disk. Only the head and tail of each transcript are read. Prints JSON. No dependencies, no cache.
// Also, each run on a click: `live` (running Claude session ids), `facts <transcript>` (cost, models and
// pull requests of one Claude transcript) and `feed <text> <command...>` (runs a command with <text> on stdin).
const fs = require("fs");
const os = require("os");
const path = require("path");

const HOME = os.homedir();
const HEAD = 48 * 1024;
const TAIL = 96 * 1024;
const MAX_OTHER = 200; // cap per non-Claude agent: keeps the cost flat however old the history is

function slice(fd, pos, len) {
  const b = Buffer.alloc(len);
  const n = fs.readSync(fd, b, 0, len, pos);
  return b.toString("utf8", 0, n);
}

function records(text, dropFirst, dropLast) {
  const lines = text.split("\n");
  if (dropFirst) lines.shift();
  if (dropLast) lines.pop();
  const out = [];
  for (const l of lines) {
    if (!l) continue;
    try { out.push(JSON.parse(l)); } catch {}
  }
  return out;
}

const base = (cwd) => path.basename(cwd.replace(/[\/]+$/, ""));

function session(agent, f) {
  return {
    id: f.id, cwd: f.cwd, project: base(f.cwd),
    worktree: /[\/]\.claude[\/]worktrees[\/]/.test(f.cwd),
    title: f.title || "(untitled)", name: f.name || "", last: (f.last || "").slice(0, 200),
    branch: f.branch || "", mtime: f.mtime, live: !!f.live, agent, path: f.path || null,
  };
}

// ---- Claude Code: ~/.claude/projects/<folder>/<id>.jsonl ------------------------------------

function readClaude(file) {
  const st = fs.statSync(file);
  const fd = fs.openSync(file, "r");
  try {
    const head = records(slice(fd, 0, Math.min(HEAD, st.size)), false, st.size > HEAD);
    const tailStart = Math.max(0, st.size - TAIL);
    const tail = st.size > HEAD ? records(slice(fd, tailStart, st.size - tailStart), tailStart > 0, false) : [];
    let cwd = "", branch = "", title = "", last = "", name = "";
    for (const r of head.concat(tail)) {
      if (!cwd && r.cwd) cwd = r.cwd;
      if (r.gitBranch) branch = r.gitBranch;
      if (r.type === "ai-title" && r.aiTitle) title = r.aiTitle;
      if (r.type === "last-prompt" && r.lastPrompt) last = r.lastPrompt;
      if (r.type === "agent-name" && r.agentName) name = r.agentName;
    }
    if (!cwd) return null;
    return session("claude", {
      id: path.basename(file, ".jsonl"), cwd, title: title || last.slice(0, 80), name, last, branch,
      mtime: Math.floor(st.mtimeMs), path: file,
    });
  } finally {
    fs.closeSync(fd);
  }
}

// Claude Code keeps one small file per running process in ~/.claude/sessions/<pid>.json.
// A session is "live" when its process is still alive (signal 0 only checks, it sends nothing).
function liveIds() {
  const dir = path.join(HOME, ".claude", "sessions");
  const ids = new Set();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return ids; }
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      if (!j.sessionId || !j.pid) continue;
      try { process.kill(j.pid, 0); ids.add(j.sessionId); } catch (e) { if (e.code === "EPERM") ids.add(j.sessionId); }
    } catch {}
  }
  return ids;
}

function claude() {
  const root = path.join(HOME, ".claude", "projects");
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return out; }
  for (const d of dirs) {
    let files = [];
    try { files = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    for (const f of files) {
      try { const s = readClaude(path.join(root, d, f)); if (s) out.push(s); } catch {}
    }
  }
  const live = liveIds();
  for (const s of out) s.live = live.has(s.id);
  return out;
}

// ---- Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl ------------------------------------
// The first record (session_meta) has the id and folder; session_index.jsonl has the thread names.

function codex() {
  const root = path.join(HOME, ".codex", "sessions");
  const names = new Map();
  try {
    for (const r of records(fs.readFileSync(path.join(HOME, ".codex", "session_index.jsonl"), "utf8"), false, false)) {
      if (r.id && r.thread_name) names.set(r.id, r.thread_name);
    }
  } catch {}
  const desc = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
  const files = [];
  for (const y of desc(root)) for (const m of desc(path.join(root, y))) for (const d of desc(path.join(root, y, m))) {
    for (const f of desc(path.join(root, y, m, d))) {
      if (f.endsWith(".jsonl")) files.push(path.join(root, y, m, d, f));
    }
    if (files.length >= MAX_OTHER) break;
  }
  const out = [];
  for (const file of files.slice(0, MAX_OTHER)) {
    try {
      const st = fs.statSync(file);
      const fd = fs.openSync(file, "r");
      let recs;
      try { recs = records(slice(fd, 0, Math.min(HEAD, st.size)), false, st.size > HEAD); } finally { fs.closeSync(fd); }
      const meta = recs.find((r) => r.type === "session_meta")?.payload;
      if (!meta || !meta.id || !meta.cwd) continue;
      let title = names.get(meta.id) || "";
      let last = "";
      for (const r of recs) {
        const it = r.type === "event_msg" && r.payload?.type === "item_completed" ? r.payload.item : null;
        if (it?.type !== "UserMessage") continue;
        const text = (it.content || []).map((c) => c.text || "").join(" ");
        const line = text.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("-"));
        if (line) { last = line; break; }
      }
      out.push(session("codex", { id: meta.id, cwd: meta.cwd, title: title || last.slice(0, 80), last, mtime: Math.floor(st.mtimeMs) }));
    } catch {}
  }
  return out;
}

// ---- Antigravity (agy): ~/.gemini/antigravity-cli/conversation_summaries.db (SQLite) ------------
// Read-only through node:sqlite (built into Node 22.5+); skipped when it is missing.

function agy() {
  // The CLI (agy) and the IDE each keep their own summaries database.
  const dbs = ["antigravity-cli", "antigravity"].map((d) => path.join(HOME, ".gemini", d, "conversation_summaries.db")).filter((f) => fs.existsSync(f));
  if (!dbs.length) return [];
  const { DatabaseSync } = require("node:sqlite");
  const out = new Map();
  for (const db of dbs) {
    try {
      const d = new DatabaseSync(db, { readOnly: true });
      try {
        const rows = d.prepare(
          "SELECT conversation_id id, title, preview, last_modified_time t, workspace_uris w FROM conversation_summaries " +
          "WHERE parent_conversation_id = '' AND step_count > 0 ORDER BY last_modified_time DESC LIMIT ?"
        ).all(MAX_OTHER);
        for (const r of rows) {
          const uri = String(r.w || "").split(/[\s,;\[\]"]+/).find((u) => u.startsWith("file://"));
          if (!uri || out.has(r.id)) continue;
          let cwd = decodeURIComponent(uri.replace(/^file:\/\//, ""));
          if (/^\/[A-Za-z]:/.test(cwd)) cwd = cwd.slice(1);
          if (/^[A-Za-z]:/.test(cwd)) cwd = cwd.replace(/\//g, "\\"); // same spelling as the other agents: one folder, one group
          out.set(r.id, session("agy", { id: r.id, cwd, title: r.title || String(r.preview || "").slice(0, 80), last: r.preview, mtime: Date.parse(r.t) || 0 }));
        }
      } finally {
        d.close();
      }
    } catch {}
  }
  return [...out.values()];
}

// ---- Facts of one Claude transcript: the last cost record and the pull requests ---------------
// Reads the whole file once, in 1 MB chunks, and parses only lines that name those records.

function facts(file) {
  if (!file.endsWith(".jsonl")) throw new Error("not a transcript");
  const fd = fs.openSync(file, "r");
  let cost = null, rest = "";
  const prs = new Map();
  const look = (line) => {
    if (!line.includes('"cost-state"') && !line.includes('"pr-link"')) return;
    let r;
    try { r = JSON.parse(line); } catch { return; }
    if (r?.type === "cost-state") cost = r;
    else if (r?.type === "pr-link" && typeof r.prUrl === "string" && r.prUrl.startsWith("https://") && !prs.has(r.prUrl)) {
      prs.set(r.prUrl, { number: Number.isInteger(r.prNumber) ? r.prNumber : null, url: r.prUrl.slice(0, 500), repo: typeof r.prRepository === "string" ? r.prRepository.slice(0, 200) : null });
    }
  };
  try {
    const b = Buffer.alloc(1024 * 1024);
    for (let pos = 0, n; (n = fs.readSync(fd, b, 0, b.length, pos)) > 0; pos += n) {
      const lines = (rest + b.toString("utf8", 0, n)).split("\n");
      rest = lines.pop();
      lines.forEach(look);
    }
    look(rest);
  } finally {
    fs.closeSync(fd);
  }
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const usage = cost?.modelUsage;
  return {
    cost: num(cost?.totalCostUSD), duration: num(cost?.totalDuration),
    models: usage && typeof usage === "object" ? Object.keys(usage).map((m) => m.slice(0, 100)).sort() : [],
    prs: [...prs.values()],
  };
}

// ---- Run: one agent failing never hides the others ------------------------------------------

process.removeAllListeners("warning"); // node:sqlite prints an "experimental" warning on stderr
const [mode, ...rest] = process.argv.slice(2);
if (mode === "live") {
  process.stdout.write(JSON.stringify([...liveIds()]));
} else if (mode === "facts") {
  process.stdout.write(JSON.stringify(facts(rest[0] || "")));
} else if (mode === "feed") {
  // exec has no stdin: this pipes <text> into <command> and passes its output and exit code back.
  const r = require("child_process").spawnSync(rest[1], rest.slice(2), { input: rest[0], encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (r.error) { process.stderr.write(String(r.error.message)); process.exit(127); }
  process.stdout.write(r.stdout || "");
  process.stderr.write(r.stderr || "");
  process.exit(r.status ?? 1);
} else {
  const all = [];
  for (const read of [claude, codex, agy]) {
    try { all.push(...read()); } catch {}
  }
  all.sort((a, b) => b.mtime - a.mtime);
  process.stdout.write(JSON.stringify(all));
}
