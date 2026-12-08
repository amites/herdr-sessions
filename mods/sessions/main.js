// Sessions: your Claude Code, Codex, Antigravity and Pi sessions grouped by folder, with search and resume.
// Same view in two modes: popup (mod.open sessions, the default) or a docked block in a layout.
// Lists from herdr-sessionsearch when it is installed (full-text search, other machines, Claude app
// sessions, summaries), else from index.js. Reads only on open, on refresh and when shown again (no timers).
// A copy opened with props.menu is only the right-click menu of one session.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, panes, exec, home, appHome, run, theme, props, closeOverlay, openOverlay, notify, layout, checking, window } from "herdr";
import {
  BIN, STR, AGENTS, agentOf, fromContract, desktopOnly, hostError, haystack, groupKey, isSearch, searchArgs, desktopArgv,
  resumeTab, freshTab, menuItems, ago, detailFacts, summaryFlow, makeSummary, SUMMARY_STEPS, blockPath, pathShown,
} from "./logic.mjs";

const MOD = "sessions";
const SCRIPT = () => `${appHome()}/mods/sessions/index.js`;
const ICON = (name) => `mods/sessions/${name}.svg`;
const pref = (k, d) => { try { return localStorage.getItem(`sessions.${k}`) ?? d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`sessions.${k}`, v); } catch {} };
const DEFAULT_LINKS = [["Projects", "https://claude.ai/projects"], ["Chats", "https://claude.ai/recents"]];
// The search index: the block's `bin` prop, else the `sessions.bin` pref, else herdr-sessionsearch on the PATH.
const binary = () => props()?.bin || pref("bin", "") || BIN;
// Where cargo and pipx-style installs put it, for an app whose PATH lacks those folders.
const INSTALLED = [".cargo/bin", ".local/bin"].map((dir) => () => `${home()}/${dir}/${BIN}`);
const binaries = () => [...new Set([binary(), ...(props()?.bin || pref("bin", "") ? [] : INSTALLED.map((at) => at()))])];
const errText = (e) => String(e?.message ?? e).slice(0, 160);
const run_ = (cmd, args, opts) => exec(cmd, args, opts);
// index.js marks which local Claude sessions are running (herdr-sessionsearch does not know).
async function markLive(rows) {
  try {
    const live = new Set(JSON.parse((await exec("node", [SCRIPT(), "live"], { timeout: 10000 })).stdout || "[]"));
    for (const s of rows) s.live = s.local !== false && s.agent === "claude" && live.has(s.id);
  } catch {}
  return rows;
}

// The herdr terminal running a live session: the agent title carries the session name (strong
// signal); else the only Claude pane whose folder matches (weak signal, must be unambiguous).
function findLive(s) {
  const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const isClaude = (x) => /claude/i.test(`${x.app ?? ""} ${x.program?.key ?? ""}`);
  const name = (s.name ?? "").toLowerCase();
  if (name) {
    const a = agents().find((x) => isClaude(x) && String(x.title ?? "").toLowerCase().includes(name));
    if (a) return a.pane;
  }
  const m = panes().filter((p) => p.terminal && isClaude(p) && norm(p.cwd) === norm(s.cwd));
  return m.length === 1 ? m[0].pane : null;
}

// Open in the Claude desktop app (macOS): `open claude://code/continue?session=<desktop id>`.
function openInApp(s) {
  const argv = desktopArgv(s, window()?.platform);
  if (!argv) return false;
  exec(argv[0], argv[1]).catch((e) => notify({ title: "Could not open the Claude app", body: errText(e), level: "error", timeout: 6000 }));
  return true;
}

// Resume: a desktop-only record opens in the app; a running local session gets its terminal focused
// (never a second `claude --resume`); anything else opens a new tab (over ssh for another machine).
// Returns false when a running session's terminal was not found.
function openSession(s) {
  if (desktopOnly(s)) return openInApp(s);
  if (s.live && s.local !== false) {
    const pane = findLive(s);
    if (!pane) return false;
    run("pane.focus", { pane });
    return true;
  }
  const tab = resumeTab(s);
  if (tab) run("tab.new", tab);
  return !!tab;
}

const URL_RE = /^https:\/\/claude\.ai\/[\w\-./?=%#]*$/; // the only links that are ever stored or launched
// Browsers: [id, short label, windows exe, macOS app, linux exe, private flag, new-window flag]
const BROWSERS = [
  ["default", "Default"],
  ["brave", "Brave", "brave", "Brave Browser", "brave-browser", "--incognito", "--new-window"],
  ["chrome", "Chrome", "chrome", "Google Chrome", "google-chrome", "--incognito", "--new-window"],
  ["edge", "Edge", "msedge", "Microsoft Edge", "microsoft-edge", "--inprivate", "--new-window"],
  ["firefox", "Firefox", "firefox", "Firefox", "firefox", "-private-window", "-new-window"],
];
const MODES = [["normal", "Normal"], ["window", "New window"], ["private", "Private"]];

// The command to open `url`: [command, args] (argv only, never a shell string) or null.
// Default browser + Normal is handled by cx.open_url; Default + other modes is not offered (unknown browser).
function launchArgv(browser, mode, platform, url) {
  if (!URL_RE.test(url)) return null;
  const b = BROWSERS.find((x) => x[0] === browser);
  if (!b || !b[2]) return null;
  const flags = mode === "private" ? [b[5]] : mode === "window" ? [b[6]] : [];
  if (platform === "windows") return ["cmd", ["/c", "start", "", b[2], ...flags, url]];
  if (platform === "macos") return mode === "normal" ? ["open", ["-a", b[3], url]] : ["open", ["-na", b[3], "--args", ...flags, url]];
  return [b[4], [...flags, url]];
}

// Saved choice. Older builds stored one combined value ("brave", "chrome", ... meaning the private mode)
// and no mode: a named browser without a saved mode is migrated to that browser + "private".
function loadChoice() {
  let browser = pref("browser", "default");
  let mode = null;
  try { mode = localStorage.getItem("sessions.mode"); } catch {}
  if (/^(brave|chrome|edge|firefox)-/.test(browser)) browser = browser.split("-")[0]; // brave-private, chrome-incognito...
  if (!BROWSERS.some((b) => b[0] === browser)) browser = "default";
  if (mode === null) {
    mode = browser === "default" ? "normal" : "private";
    setPref("browser", browser);
    setPref("mode", mode);
  }
  if (!MODES.some((m) => m[0] === mode) || browser === "default") mode = "normal";
  return [browser, mode];
}
const loadLinks = () => {
  try {
    const v = JSON.parse(pref("links", "[]"));
    return Array.isArray(v) ? v.filter((l) => l && typeof l.name === "string" && URL_RE.test(String(l.url))) : [];
  } catch { return []; }
};

export default class Sessions extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle(); // lets Esc and Tab reach the root while the search has focus
    // A copy opened as one session's right-click menu (openMenu) is only that menu.
    if (props()?.menu) {
      this.items = menuItems(props().menu.session, { platform: window()?.platform, resume: props().menu.resume });
      this.at = Math.max(0, this.items.findIndex((it) => !it.off));
      this.handle.focus();
      return;
    }
    this.popup = !!props()?.overlay; // opened with mod.open: a popup instead of a docked block
    this.sessions = [];
    this.bin = null; // the search index's command once `list --json` answered; null: index.js
    this.loading = true;
    this.error = "";
    this.filter = "";
    this.search = null; // a full-text search: { query, rows, error }
    this.details = null; // the session shown in place of the list: { s, facts }
    this.sums = {}; // summary state by session key: { step, summary, model, error }
    this.agent = "all"; // agent filter: all | claude | codex | agy | pi
    this.collapsed = {};
    this.links = loadLinks();
    [this.browser, this.mode] = loadChoice();
    this.notice = null; // { id, text }: why a row did not open (running outside herdr, a refused ssh target)
    this.hint = ""; // inline hint of the claude.ai section
    this.linkHov = "";
    this.hov = ""; // key of the hovered group heading
    this.rowHov = ""; // id of the hovered row
    this.menu = false; // open dropdown: false | "sort" | "browser" (one at a time)
    this.shown = null; // docked: whether the block was on screen at the last render
    this.sortBy = pref("sort", "recent"); // recent | name
    this.grouped = pref("group", "on") !== "off"; // off: one flat list by date
    this.input = InputState.new({ placeholder: "Search sessions…  / searches what was said" });
    this.input.on("change", (_e, cx) => {
      const text = this.input.value().trim();
      this.filter = (this.bin && isSearch(text) ? text.replace(/^\/+/, "") : text).toLowerCase();
      if (this.search && text !== this.search.query) this.search = null;
      this.notice = null;
      this.hint = "";
      cx.notify();
    });
    // Enter: a `/` search runs it; otherwise the first session shown opens.
    this.input.on("submit", (_e, cx) => {
      if (this.bin && isSearch(this.input.value())) return this.fullSearch(cx);
      const first = this.visible()[0];
      if (first) this.activate(first, cx);
    });
    this.load(cx);
    if (this.popup) this.input.focus();
  }

  // The list: herdr-sessionsearch `list --json` when it answers, else index.js as before.
  load(cx, quiet = false) {
    this.loading = true;
    if (!quiet) cx.notify(); // quiet: called from render, which must not notify
    cx.spawn(async (cx) => {
      let bin = null;
      let rows = null;
      for (const candidate of binaries()) {
        try {
          // The first list on an empty index scans every transcript (half a minute on a big history);
          // later ones answer in well under a second. A timeout falls back to index.js.
          const r = await exec(candidate, ["list", "--json"], { timeout: 90000 });
          if (r.code === 0) { rows = JSON.parse(r.stdout || "[]").map(fromContract); bin = candidate; break; }
        } catch {} // not there (or not JSON): try the next, then the built-in reader
      }
      this.bin = rows ? bin : null;
      try {
        if (rows) this.sessions = await markLive(rows);
        else {
          const r = await exec("node", [SCRIPT()], { timeout: 15000 });
          this.sessions = JSON.parse(r.stdout || "[]");
        }
        this.error = "";
      } catch (e) {
        this.error = errText(e);
      }
      if (this.details) this.details.s = this.sessions.find((s) => s.id === this.details.s.id && s.machine === this.details.s.machine) ?? this.details.s;
      this.loading = false;
      cx.notify();
    });
  }

  // Full-text search of what was said (`search --json`): Enter on a `/` query, or Tab.
  fullSearch(cx) {
    const query = this.input.value().trim();
    const args = searchArgs(query);
    if (!this.bin || !args) return;
    const st = this.search = { query, rows: null, error: "" };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.bin, args, { timeout: 20000 });
        if (r.code !== 0) throw new Error((r.stderr || `exit ${r.code}`).trim());
        st.rows = await markLive(JSON.parse(r.stdout || "[]").map(fromContract));
      } catch (e) {
        st.error = errText(e);
      }
      if (this.search === st) cx.notify();
    });
  }

  // A click (popup) or Enter: open it. Docked, a click shows its details instead.
  activate(s, cx) {
    this.notice = null;
    if (!openSession(s)) {
      const text = s.live && s.local !== false ? "running outside herdr" : hostError(s);
      if (text) { this.notice = { id: s.id, text }; cx?.notify(); }
      return;
    }
    if (this.popup) closeOverlay(props()?.overlay); // get out of the way once a session opens
  }

  // The details view, in place of the list. Facts and the summary are read now, once.
  openDetails(s, cx) {
    const d = this.details = { s, facts: null };
    cx.notify();
    if (s.local !== false && s.agent === "claude" && s.path) {
      cx.spawn(async (cx) => {
        try {
          const r = await exec("node", [SCRIPT(), "facts", s.path], { timeout: 20000 });
          if (r.code === 0) d.facts = JSON.parse(r.stdout);
        } catch {}
        if (this.details === d) cx.notify();
      });
    }
    this.summarize(s, cx, false);
  }

  // The summary: the cached one, else one made now (summaryFlow). Only from the details view.
  summarize(s, cx, again) {
    if (!this.bin || desktopOnly(s)) return;
    const key = `${s.machine}/${s.agent}/${s.id}`;
    const cur = this.sums[key];
    if (cur && (cur.step || cur.summary || (cur.error && !again))) return; // running, done, or failed until Retry
    const st = this.sums[key] = { step: "checking", summary: "", model: "", error: "" };
    cx.spawn(async (cx) => {
      const opts = { bin: this.bin, node: "node", script: SCRIPT(), cwd: home(), onStep: (k) => { st.step = k; cx.notify(); } };
      try {
        const r = again ? await makeSummary(run_, s, opts) : await summaryFlow(run_, s, opts);
        st.summary = r?.summary ?? "";
        st.model = r?.model ?? "";
        st.error = r?.error ?? "";
      } catch (e) {
        st.error = errText(e);
      }
      st.step = "";
      cx.notify();
    });
  }

  // The right-click menu, as a popup at the pointer drawn by another copy of this mod.
  openMenu(s, resume = true) {
    const items = menuItems(s, { platform: window()?.platform, resume });
    openOverlay({ mod: MOD, kind: "popup", width: 300, height: 34 + items.length * 28 + 10,
      props: { menu: { session: s, resume, parent: this.popup ? props()?.overlay : null } } });
  }

  // A menu item picked (in the menu copy).
  choose(it, cx) {
    const p = props().menu;
    if (it.off) return;
    const close = (parent) => { closeOverlay(props().overlay); if (parent && p.parent) closeOverlay(p.parent); };
    if (it.key === "resume") {
      const ok = openSession(p.session);
      if (!ok) notify({ title: "Running outside herdr", body: p.session.title, level: "warning", timeout: 4000 });
      return close(ok);
    }
    if (it.key === "app") return close(openInApp(p.session));
    cx.write_to_clipboard(it.copy);
    notify({ title: it.label.replace(/^Copy/, "Copied"), body: it.copy, level: "success", timeout: 2500 });
    close(false);
  }

  rowMenuView(t) {
    const p = props().menu, items = this.items;
    return v_flex().id("sessions-row-menu").track_focus(this.handle).size_full().p(5).bg(t.popover).text_size(12)
      .on_key_down((e, cx) => {
        const step = (d) => { for (let i = 1; i <= items.length; i++) { const j = (this.at + d * i + items.length * i) % items.length; if (!items[j].off) return j; } return this.at; };
        if (e.key === "down") this.at = step(1);
        else if (e.key === "up") this.at = step(-1);
        else if (e.key === "enter") return this.choose(items[this.at], cx);
        else if (e.key === "escape") return closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(p.session.title))
      .children(items.map((it, i) => h_flex().id(`mi-${it.key}`).h(28).px(8).gap(8).rounded(6).items_center()
        .text_color(it.off ? t.dim : t.foreground)
        .when(i === this.at && !it.off, (el) => el.bg(t.selected))
        .when(!it.off, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click((_e, cx) => this.choose(it, cx)))
        .child(div().flex_none().child(it.label))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(it.value))));
  }

  // The rows the list shows now, in order (Enter opens the first).
  visible() {
    const groups = this.groups();
    return this.grouped ? groups.flatMap((g) => (this.collapsed[g.key] && !this.filter ? [] : g.items))
      : groups.flatMap((g) => g.items).sort((a, b) => b.mtime - a.mtime);
  }

  // Open a claude.ai link in the chosen browser; the URL is re-validated and only argv arrays are used.
  openLink(url, cx) {
    if (!URL_RE.test(url)) return;
    const argv = launchArgv(this.browser, this.mode, window()?.platform, url);
    if (!argv) return cx.open_url(url);
    exec(argv[0], argv[1]).catch(() => {});
    if (this.popup) closeOverlay(props()?.overlay);
  }

  // Pin the claude.ai link in the clipboard; name = typed text, else the last path segment.
  pinLink(cx) {
    const url = (cx.read_from_clipboard() ?? "").trim();
    if (!URL_RE.test(url)) { this.hint = "Copy a claude.ai link first"; return cx.notify(); }
    if (this.links.some((l) => l.url === url)) { this.hint = "Already pinned"; return cx.notify(); }
    const typed = this.input.value().trim().slice(0, 40);
    const seg = decodeURIComponent(url.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? "claude.ai");
    this.links = [...this.links, { name: typed || seg.slice(0, 40), url }];
    setPref("links", JSON.stringify(this.links));
    this.hint = "";
    if (typed) { this.input.set_value?.(""); this.filter = ""; }
    cx.notify();
  }

  unpin(url, cx) {
    this.links = this.links.filter((l) => l.url !== url);
    setPref("links", JSON.stringify(this.links));
    cx.notify();
  }

  groups() {
    const q = this.filter;
    const by = new Map();
    // A full-text search shows its own results; the typed words already chose them.
    const rows = this.search ? this.search.rows ?? [] : this.sessions;
    for (const s of rows) {
      if (this.agent !== "all" && (s.agent ?? "claude") !== this.agent) continue;
      if (!this.search && q && !haystack(s).includes(q)) continue;
      const key = groupKey(s);
      if (!by.has(key)) by.set(key, { key, cwd: s.cwd, project: s.project, worktree: s.worktree, machine: s.machine, target: s.target, local: s.local !== false, items: [] });
      by.get(key).items.push(s);
    }
    const out = [...by.values()]; // already sorted by date: most recent folder first
    if (this.sortBy === "name") out.sort((a, b) => a.project.localeCompare(b.project));
    return out;
  }

  // A small word after the title: `muted` for what it is (agent, machine), `dim` for state.
  tag(text, color) {
    return div().flex_none().text_size(10).text_color(color).child(text);
  }

  // One session: title left, tags and age right in `dim`; a search result adds the matched text
  // under it. A live session (running in a Claude Code process) gets an accent dot and jumps to its
  // terminal. Popup: a click opens it and the hover button shows details. Docked: the reverse.
  row(s, t) {
    const branch = s.branch && s.branch !== "HEAD" ? `${s.branch}\n` : "";
    const where = s.local === false ? `on ${s.machine}\n` : "";
    const app = s.desktop ? `${desktopOnly(s) ? STR.noTranscript : "Also in the Claude app"}\n` : "";
    const tip = `${s.live ? "Open in herdr\n" : ""}${where}${app}${branch}${(s.last || s.title).slice(0, 110)}`;
    const hot = this.rowHov === `${s.machine}/${s.id}`;
    const click = (cx) => (this.popup ? this.activate(s, cx) : this.openDetails(s, cx));
    const other = (cx) => (this.popup ? this.openDetails(s, cx) : this.activate(s, cx));
    return v_flex().id(`s-${s.machine}-${s.id}`).justify_center().h(s.snippet ? 42 : 28).px(10).rounded(6).relative().cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .active((x) => x.bg(t.selected))
      .on_hover((on, cx) => {
        const k = `${s.machine}/${s.id}`;
        if (on && this.rowHov !== k) { this.rowHov = k; cx.notify(); }
        else if (!on && this.rowHov === k) { this.rowHov = ""; cx.notify(); }
      })
      .on_click((_e, cx) => click(cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu(s); })
      .tooltip(tip)
      // The live dot sits in the left gutter so titles stay aligned.
      .when(s.live, (el) => el.child(div().absolute().left(1).top(11).size(5).rounded(3).bg(t.accent)))
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(desktopOnly(s) ? t.muted : t.foreground).child(s.title))
        .when(!!agentOf(s).label, (el) => el.child(this.tag(agentOf(s).label, t.muted)))
        .when(s.local === false && !!s.machine, (el) => el.child(this.tag(s.machine, t.muted)))
        .when(!!s.desktop, (el) => el.child(this.tag(STR.app, t.dim)))
        .when(!!s.desktop?.archived, (el) => el.child(this.tag(STR.archived, t.dim)))
        .when(!hot, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(this.notice?.id === s.id ? this.notice.text : ago(s.mtime))))
        .when(hot, (el) => el.child(this.popup
          ? this.tool(`info-${s.machine}-${s.id}`, "info", "Details", t, (cx) => other(cx))
          : this.tool(`play-${s.machine}-${s.id}`, desktopOnly(s) ? "external" : "play", desktopOnly(s) ? STR.openApp : STR.resume, t, (cx) => other(cx)))))
      .when(!!s.snippet, (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(String(s.snippet).replace(/\s+/g, " "))));
  }

  newSession(g) {
    const tab = freshTab(g);
    if (!tab) return notify({ title: "Could not start a session", body: hostError(g) ?? g.cwd, level: "error", timeout: 6000 });
    run("tab.new", tab);
    if (this.popup) closeOverlay(props()?.overlay);
  }

  // Small icon button inside a heading; its press must not fold the group.
  tool(id, icon, tip, t, fn) {
    return div().id(id).flex_none().p(4).rounded(5).cursor_pointer().text_color(t.muted)
      .hover((x) => x.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .tooltip(tip)
      .child(svg(ICON(icon)).size(13));
  }

  // Heading: bold name + crisp chevron; on hover the count gives way to "sort" and "+" buttons.
  head(g, t, first) {
    const open = !(this.collapsed[g.key] && !this.filter);
    const hot = this.hov === g.key;
    return h_flex().id(`g-${g.key}`).gap(4).items_center().h(26).px(10).mt(first ? 2 : 16).rounded(6).cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .on_hover((on, cx) => {
        if (on && this.hov !== g.key) { this.hov = g.key; cx.notify(); }
        else if (!on && this.hov === g.key) { this.hov = ""; cx.notify(); }
      })
      .on_click((_e, cx) => { this.collapsed[g.key] = open; cx.notify(); })
      .tooltip(g.local ? g.cwd : `${g.machine}: ${g.cwd}`)
      .child(div().min_w(0).truncate().text_size(12).font_bold().text_color(t.foreground).child(g.project))
      .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(13).flex_none().text_color(hot ? t.foreground : t.muted))
      .when(g.worktree, (el) => el.child(div().flex_none().ml(2).text_size(10).text_color(t.dim).child("worktree")))
      .when(!g.local && !!g.machine, (el) => el.child(div().flex_none().ml(2).text_size(10).text_color(t.muted).child(g.machine)))
      .child(div().flex_1())
      .when(!hot, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(String(g.items.length))))
      .when(hot, (el) => el
        .child(this.tool(`sort-${g.key}`, "sort", "Sort and group", t, (cx) => { this.toggleMenu("sort", cx); }))
        .child(this.tool(`new-${g.key}`, "plus", `New session in ${g.project}`, t, () => this.newSession(g))));
  }

  // Dropdown under the header: sort groups by Recent | Name, group by folder on | off.
  toggleMenu(kind, cx) {
    this.menu = this.menu === kind ? false : kind; // opening one closes the other
    cx.notify();
  }

  // Dropdown for the claude.ai chip, opening upward from the section: pick the browser/mode for links.
  browserMenu(t, opt) {
    const title = (x) => div().px(8).pt(6).pb(2).text_size(10).font_semibold().text_color(t.dim).child(x);
    const dflt = this.browser === "default";
    return v_flex().id("sessions-browser-menu").absolute().bottom(this.linksHeight()).right(14).w(190).p(4).rounded(8).bg(t.popover)
      .border_1().border_color(t.border).shadow_md()
      .child(title("Browser"))
      .children(BROWSERS.map(([id, label]) => opt(`m-b-${id}`, label, this.browser === id, () => {
        this.browser = id; setPref("browser", id);
        if (id === "default") { this.mode = "normal"; setPref("mode", "normal"); }
      }, false, true)))
      .child(title(dflt ? "Mode (pick a browser)" : "Mode"))
      .children(MODES.map(([id, label]) => opt(`m-m-${id}`, label, this.mode === id, () => { this.mode = id; setPref("mode", id); }, dflt && id !== "normal")));
  }

  // Height of the claude.ai section, to anchor its dropdown right above it.
  linksHeight() {
    return 4 + 24 + Math.min(112, 24 * (this.links.length + DEFAULT_LINKS.length)) + 6 + 1;
  }

  menuView(t) {
    const opt = (id, label, on, fn, off = false, keep = false) => h_flex().id(id).items_center().gap(8).h(26).px(8).rounded(5).when(off, (x) => x.opacity(0.4), (x) => x.cursor_pointer())
      .when(!off, (x) => x.hover((y) => y.bg(t.hover)))
      .on_click((_e, cx) => { if (off) return; fn(); if (!keep) this.menu = false; cx.notify(); }) // a browser pick keeps the menu open for the mode
      .child(div().w(12).flex_none().when(on, (el) => el.child(svg(ICON("check")).size(12).text_color(t.accent))))
      .child(div().text_size(12).text_color(t.foreground).child(label));
    if (this.menu === "browser") return this.browserMenu(t, opt);
    const title = (x) => div().px(8).pt(6).pb(2).text_size(10).font_semibold().text_color(t.dim).child(x);
    return v_flex().id("sessions-menu").absolute().top(78).right(14).w(190).p(4).rounded(8).bg(t.popover)
      .border_1().border_color(t.border).shadow_md()
      .child(title("Sort groups by"))
      .child(opt("m-recent", "Recent", this.sortBy === "recent", () => { this.sortBy = "recent"; setPref("sort", "recent"); }))
      .child(opt("m-name", "Name", this.sortBy === "name", () => { this.sortBy = "name"; setPref("sort", "name"); }))
      .child(title("Group by folder"))
      .child(opt("m-on", "On", this.grouped, () => { this.grouped = true; setPref("group", "on"); }))
      .child(opt("m-off", "Off (flat list by date)", !this.grouped, () => { this.grouped = false; setPref("group", "off"); }));
  }

  // Compact "Browser · mode": just the browser when Normal, "Default" alone for the default browser.
  browserLabel() {
    const name = BROWSERS.find((b) => b[0] === this.browser)?.[1] ?? "Default";
    const mode = this.mode === "normal" ? "" : ` · ${MODES.find((m) => m[0] === this.mode)?.[1].toLowerCase()}`;
    return name + mode;
  }

  // One claude.ai row: name and a small arrow; pinned ones show an "x" on hover.
  linkRow(name, url, t, pinned) {
    const hot = this.linkHov === url;
    return h_flex().id(`l-${url}`).h(24).px(10).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((x) => x.bg(t.hover))
      .on_hover((on, cx) => {
        if (on && this.linkHov !== url) { this.linkHov = url; cx.notify(); }
        else if (!on && this.linkHov === url) { this.linkHov = ""; cx.notify(); }
      })
      .on_click((_e, cx) => this.openLink(url, cx))
      .tooltip("Open in " + (this.browser === "default" ? "default browser" : this.browserLabel()) + String.fromCharCode(10) + url)
      .child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(name))
      .child(svg(ICON("external")).size(10).flex_none().text_color(t.dim))
      .child(div().flex_1())
      .when(pinned && hot, (el) => el.child(this.tool(`unpin-${url}`, "close", "Remove", t, (cx) => this.unpin(url, cx))));
  }

  // "claude.ai" section: pinned links, then the two defaults. Fixed under the list, capped in height.
  linksView(t) {
    const hot = this.linkHov === "head";
    return v_flex().w_full().flex_none().border_t(1).border_color(t.border).px(6).pb(6)
      .child(h_flex().id("links-head").gap(4).items_center().h(24).px(10).mt(4)
        .on_hover((on, cx) => {
          if (on && this.linkHov !== "head") { this.linkHov = "head"; cx.notify(); }
          else if (!on && this.linkHov === "head") { this.linkHov = ""; cx.notify(); }
        })
        .child(div().text_size(11).font_semibold().text_color(t.muted).child("claude.ai"))
        .child(div().flex_1())
        .when(this.hint, (el) => el.child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(this.hint)))
        .child(h_flex().id("browser-chip").h(20).px(6).gap(3).flex_none().items_center().rounded(5).cursor_pointer()
          .text_size(10.5).text_color(t.muted).bg(t.raised)
          .hover((x) => x.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.toggleMenu("browser", cx)).tooltip("Open links in…")
          .child(this.browserLabel())
          .child(svg(ICON("chevron-down")).size(10).flex_none()))
        .when(hot, (el) => el.child(this.tool("pin-link", "plus", "Pin the link in your clipboard", t, (cx) => this.pinLink(cx)))))
      .child(v_flex().max_h(112).overflow_y_scrollbar()
        .children([...this.links.map((l) => this.linkRow(l.name, l.url, t, true)), ...DEFAULT_LINKS.map(([n, u]) => this.linkRow(n, u, t, false))]));
  }

  // One chip per agent that has sessions, with its count; shown only when there are at least two.
  agentRow(t) {
    const n = {};
    for (const s of this.sessions) n[s.agent ?? "claude"] = (n[s.agent ?? "claude"] ?? 0) + 1;
    const keys = Object.keys(AGENTS).filter((k) => n[k]);
    if (keys.length < 2) { this.agent = "all"; return null; }
    if (this.agent !== "all" && !n[this.agent]) this.agent = "all";
    const chip = (k, label, count) => {
      const on = this.agent === k;
      return h_flex().id(`agent-${k}`).h(20).px(8).gap(4).flex_none().items_center().rounded(10).cursor_pointer()
        .when(on, (x) => x.bg(t.raised), (x) => x.hover((y) => y.bg(t.hover)))
        .on_click((_e, cx) => { this.agent = k; cx.notify(); })
        .child(div().text_size(11).text_color(on ? t.foreground : t.muted).child(label))
        .child(div().text_size(10).text_color(t.dim).child(String(count)));
    };
    return h_flex().gap(4).flex_none().mx(12).mb(6).items_center()
      .child(chip("all", "All", this.sessions.length))
      .children(keys.map((k) => chip(k, AGENTS[k].name, n[k])));
  }

  // A plain button; `primary` draws its border in the accent, `off` greys it out and says why.
  button(id, label, t, fn, primary = false, off = null) {
    const el = h_flex().id(id).px(9).py(4).rounded(6).items_center().text_size(12).flex_none()
      .border_1().border_color(primary && !off ? t.accent : t.border);
    if (off) return el.text_color(t.dim).tooltip(off).child(label);
    return el.cursor_pointer().text_color(primary ? t.foreground : t.muted)
      .hover((x) => x.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => fn(cx)).child(label);
  }

  // The summary block: cached or made on open (never in the background), progress and errors inline.
  summaryView(s, t) {
    if (!this.bin) return null;
    if (desktopOnly(s)) return div().text_size(12).text_color(t.dim).child(STR.noTranscript);
    const st = this.sums[`${s.machine}/${s.agent}/${s.id}`];
    const label = div().text_size(11).text_color(t.dim).child(st?.model && st.summary ? `Summary · ${st.model}` : "Summary");
    const box = v_flex().gap(4).child(label);
    if (!st || st.step) return box.child(div().text_size(12).text_color(t.dim).child(SUMMARY_STEPS[st?.step] ?? SUMMARY_STEPS.checking));
    if (st.summary) box.child(div().text_size(12.5).text_color(t.foreground).child(st.summary));
    if (st.error) box.child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(st.error))
      .when(!st.summary, (el) => el.child(this.button("summary-retry", "Summarize", t, (cx) => { this.summarize(s, cx, true); cx.notify(); }))));
    return box;
  }

  // One session in place of the list: what it is, its actions, its summary and every fact known.
  detailsView(t) {
    const d = this.details, s = d.s;
    const fact = (label, value) => h_flex().gap(10).items_start()
      .child(div().w(80).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(value));
    const prs = (d.facts?.prs ?? []).filter((p) => /^https:\/\//.test(p.url));
    const appArgv = s.desktop ? desktopArgv(s, window()?.platform) : null;
    const tags = [agentOf(s).label, s.local === false ? s.machine : "", s.desktop ? STR.app : "", s.desktop?.archived ? STR.archived : ""].filter(Boolean);
    return v_flex().w_full().flex_1().min_h(0)
      .child(h_flex().h(30).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().id("details-back").w(18).flex_none().cursor_pointer().text_color(t.muted).hover((x) => x.text_color(t.foreground))
          .on_click((_e, cx) => { this.details = null; cx.notify(); }).tooltip("Back (Esc)").child("←"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(s.project || s.cwd))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(s.mtime))))
      .child(div().id("details-body").flex_1().min_h(0).p(14).overflow_y_scrollbar()
        .child(v_flex().gap(12)
          .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(s.title))
          .when(tags.length > 0, (el) => el.child(h_flex().gap(6).children(tags.map((x) => this.tag(x, t.muted)))))
          .child(h_flex().gap(6).flex_wrap().items_center()
            .when(!desktopOnly(s), (el) => el.child(this.button("details-resume", s.live ? "Go to session" : `▶ ${STR.resume}`, t, (cx) => this.activate(s, cx), true)))
            .when(!!s.desktop, (el) => el.child(this.button("details-app", STR.openApp, t, () => { if (openInApp(s) && this.popup) closeOverlay(props()?.overlay); }, desktopOnly(s), appArgv ? null : "macOS only")))
            .child(this.button("details-copy", "Copy ▾", t, () => this.openMenu(s, false))))
          .when(this.notice?.id === s.id, (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.notice?.text ?? "")))
          .when(!!s.snippet, (el) => el.child(div().text_size(12).text_color(t.muted).child(String(s.snippet).replace(/\s+/g, " "))))
          .children([this.summaryView(s, t)].filter(Boolean))
          .child(v_flex().gap(6).pt(12).border_t(1).border_color(t.border).text_size(12)
            .children(detailFacts(s, d.facts, home()).map(([label, value]) => fact(label, value)))
            .when(prs.length > 0, (el) => el.child(fact("Pull requests", h_flex().gap(4).flex_wrap()
              .children(prs.map((p, i) => div().id(`details-pr-${i}`).px(5).rounded(4).border_1().border_color(t.border).text_color(t.accent)
                .cursor_pointer().hover((x) => x.bg(t.hover)).on_click((_e, cx) => cx.open_url(p.url))
                .child(`#${p.number ?? "?"}${p.repo ? " " + p.repo : ""} ↗`)))))))));
  }

  // Docked: reload when the block is shown again (a stack switched to it, a hidden column shown).
  watchShown(cx) {
    if (this.popup || checking()) return;
    const shown = pathShown(blockPath(layout(), MOD, props()?.block ?? null));
    if (shown && this.shown === false) this.load(cx, true);
    this.shown = shown;
  }

  render(cx) {
    const t = theme();
    if (props()?.menu) return this.rowMenuView(t);
    this.watchShown(cx);
    const agentRow = this.agentRow(t); // first: it may reset a stale agent filter
    const groups = this.groups();
    const list = v_flex().w_full().flex_1().min_h(0).px(6).pb(8).overflow_y_scrollbar();
    const note = (text, color = t.dim) => list.child(div().p(10).text_size(11).text_color(color).child(text));
    const typed = this.input.value().trim();
    if (this.search) {
      if (this.search.error) note(`Search failed: ${this.search.error}`, t.blocked);
      else if (!this.search.rows) note("Searching what was said…");
      else if (!groups.length) note("Nothing said matches");
    } else if (this.error) note(`Could not read: ${this.error}`);
    else if (this.bin && isSearch(typed)) note(STR.searchHint);
    else if (!groups.length) note(this.loading ? "Reading sessions… (a first run builds the search index)" : "No results");
    if (this.grouped) groups.forEach((g, i) => {
      list.child(this.head(g, t, i === 0));
      if (!(this.collapsed[g.key] && !this.filter && !this.search)) for (const s of g.items) list.child(this.row(s, t));
    });
    else for (const s of groups.flatMap((g) => g.items).sort((a, b) => b.mtime - a.mtime)) list.child(this.row(s, t));
    return v_flex().id("sessions").relative().track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.menu) { this.menu = false; cx.stop_propagation(); cx.notify(); } // Esc closes the menu first
        else if (e.key === "escape" && this.details) { this.details = null; cx.stop_propagation(); cx.notify(); } // then the details
        else if (e.key === "tab" && this.bin && typed && !this.details) { cx.stop_propagation(); this.fullSearch(cx); } // Tab: full-text search
      })
      .when(this.popup, (e) => e.w_full().h(560), (e) => e.size_full().min_w(0).items_stretch()).bg(this.popup ? t.popover : t.surface).text_size(12)
      .child(h_flex().items_center().gap(6).px(14).pt(12).pb(8)
        .child(div().flex_1().text_size(12.5).font_semibold().text_color(t.foreground).child("Sessions"))
        .child(div().id("sessions-sort").p(4).rounded(5).cursor_pointer()
          .when(this.menu === "sort", (x) => x.bg(t.raised)) // pressed look while the menu is open
          .hover((x) => x.bg(t.hover))
          .on_click((_e, cx) => this.toggleMenu("sort", cx)).tooltip("Sort and group")
          .child(svg(ICON("sort")).size(12).text_color(t.dim)))
        .child(div().id("sessions-refresh").p(4).rounded(5).cursor_pointer()
          .hover((x) => x.bg(t.hover))
          .on_click((_e, cx) => this.load(cx)).tooltip("Refresh")
          .child(svg(ICON("refresh")).size(12).text_color(t.dim))))
      .when(!!this.details, (el) => el.child(this.detailsView(t)))
      .when(!this.details, (el) => el
        .child(h_flex().h(28).flex_none().mx(12).mb(6).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(11.5).text_color(t.foreground)))
        .children([agentRow].filter(Boolean))
        .child(list)
        .child(this.linksView(t)))
      // A transparent layer under the menu: any click outside it only closes the menu.
      .when(this.menu, (el) => el
        .child(div().id("sessions-menu-away").absolute().inset_0()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.menu = false; cx.notify(); }))
        .child(this.menuView(t)));
  }
}
