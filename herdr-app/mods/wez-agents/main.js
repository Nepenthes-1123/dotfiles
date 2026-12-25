// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
//
// herdr-app 0.1.18 の同梱 agents mod (Apache-2.0) を `mod.clone` で複製したもの。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - LEADER f のラベルジャンプのラベルを、行の左端に描く
//   - ボタンに触れたときの文字色を foreground から accent にする (DESIGN.md の「反応と動き」)
//   - 作業が終わった瞬間に、状態の印の場所で星を一度またたかせる (DESIGN.md のきらめき)
//   - 文字の大きさを DESIGN.md の 11・12・13・15 にそろえる
//   - 行の高さと角丸を DESIGN.md (1 行は 28、2 行は 44、見出しは 30、角丸 8) にそろえる
//   - アイコンのボタンを DESIGN.md (26 の正方形・角丸 8、触れると文字が accent) にそろえる
//   - 小さなバッジと状態の印を DESIGN.md (バッジはピル形、印は丸 7・線の丸・明滅する丸) にそろえる
//   - 行の背景 (hover・selected) を、色の層の opacity の transition でゆっくり変える (DESIGN.md の「反応と動き」)
//   - 選んでいる行を DESIGN.md (selected と頭の花びら) にそろえる
//   - 入りきらない名前を「…」で切らず、見えている末尾をだんだん薄くして消す (DESIGN.md の「形」)
//   - 一覧のスクロールバーを、いつも出すのではなくマウスが乗ったときだけ出す
//   - 名前の後ろの「· タブの名前」は、名前を全部出してなお余る幅があるときだけ出す

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, settings } from "herdr";

// 同じ周期でそろって明滅すると機械的に見えるので、印ごとに速さを変える。描き直しで変わらないよう ID から決める
function breath(key) {
  let h = 0;
  for (const ch of String(key ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { from: 0.3, to: 1, period: 3500 + (h % 2001) };
}

// 長い名前を「…」で切らず、見えている末尾をだんだん薄くして溶かす。GPUI には文字のマスクも
// グラデーションの文字色も無いので、文字ごとに opacity を変える。どこで切れるかは分からないため、
// 文字の全幅と箱の幅を測り、全角を半角 2 文字分として各文字の位置を見積もる
const MELT_PX = 26;
const meltSizes = new Map();
function melt(key, text) {
  const s = meltSizes.get(key) ?? {};
  meltSizes.set(key, s);
  const str = String(text ?? "");
  if (s.text !== str) {
    s.text = str;
    delete s.full;
  }
  const chars = [...str];
  let parts = [str];
  const cut = s.full > s.box + 0.5;
  if (cut) {
    const units = chars.map((ch) => (ch.codePointAt(0) > 0x2e7f ? 2 : 1));
    const px = s.full / units.reduce((a, b) => a + b, 0);
    parts = [""];
    let x = 0, i = 0;
    for (; i < chars.length && x < s.box; i++) {
      const fade = (s.box - (x + (units[i] * px) / 2)) / MELT_PX;
      if (fade >= 1) parts[0] += chars[i];
      else parts.push(div().opacity(Math.max(0.04, fade)).child(chars[i]));
      x += units[i] * px;
    }
  }
  const track = (field) => (size, cx) => {
    if (Math.abs((s[field] ?? 0) - size.width) > 0.5) {
      s[field] = size.width;
      cx.notify();
    }
  };
  return h_flex().id(`${key}-melt`).min_w(0).overflow_hidden().whitespace_nowrap().on_size_change(track("box"))
    // 分けて描くと丸めで幅が 1px ほど変わり、その幅で切り方を決め直すと描き直しが止まらなくなる
    // (その間はスクロールもクリックも効かない)。分けている間は、1 つで描いたときの幅に留める
    .child(h_flex().id(`${key}-text`).flex_none().whitespace_nowrap().when(cut, (el) => el.w(s.full / (settings().zoom ?? 1))).on_size_change(track("full"))
      .children(parts.map((p) => (typeof p === "string" ? div().child(p) : p))));
}

// 背景色は transition で動かせない (動かせるのは opacity・大きさ・位置だけ) ので、色の層を下に敷いて不透明度を動かす
function wash(key, color, on, radius) {
  return div().id(key).absolute().left(0).right(0).top(0).bottom(0).rounded(radius).bg(color)
    .opacity(on ? 1 : 0).transition("opacity", { duration: on ? 200 : 450, easing: "ease-in-out" });
}

// LEADER f のラベル。wez-status が shared("jump") に { labels: { "<種類>:<id>": "a" }, typed } を置く。
// 打ちかけのラベルに合わないものは出さない。行の作りを変えないよう、左端に重ねて描く
// 選んでいる行の花びら (DESIGN.md の選択の印)。Nerd Font の字形で UI のフォントには無いので端末のフォントで描き、
// 行の作りを変えないよう左の余白に重ねる
const petal = (t) => div().absolute().left(3).top(0).bottom(0).flex().items_center()
  .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent).child("\u{f1885}"));

function jumpBadge(key) {
  const jump = shared("jump");
  const label = jump?.labels?.[key];
  if (!label || !label.startsWith(jump.typed ?? "")) return [];
  const t = theme();
  return [div().absolute().left(2).top(0).bottom(0).flex().items_center()
    .child(div().px(4).h(16).flex().items_center().rounded(4).bg(t.ansi3).text_color(t.accent_foreground).text_size(11).font_bold().child(label))];
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const SPARK = "\u{f0ae2}";
const SPARKLE = [SPARK, SPARK, "\u00b7", " "];
const SPARKLE_MS = 320;
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };
// 「· タブの名前」を出すのに要る幅。これより狭いと薄く消える部分しか見えず、名前の幅を奪うだけになる
const DETAIL_MIN = 40;

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    this.sparks = new Map();
    this.rooms = new Map(); // エージェント -> 名前と「· タブの名前」を並べる欄の幅 (window px)
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(13)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(28)
        .px(8)
        .gap(9)
        .rounded(8)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(28)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(13)
      .when(on, (el) => el.bg(t.selected).child(petal(t)))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(melt(`sub-${k.address}-name`, k.name || k.template || k.program?.name || k.address).flex_1().text_color(on ? t.foreground : t.muted))
      .child(this.status(t, { status: st, address: k.address }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  // frames はすべてのビューで時計を共有していて途中の絵から始まるので使わず、終わった時刻から絵を選んで描き直す
  sparkle(before, list, now, cx) {
    if (before) for (const a of list) if (before.get(a.address) === "working" && (a.status === "done" || a.status === "idle")) this.sparks.set(a.address, now);
    for (const [address, at] of this.sparks) if (now - at >= SPARKLE.length * SPARKLE_MS) this.sparks.delete(address);
    if (!this.sparks.size || this.sparkTick) return;
    this.sparkTick = true;
    cx.timer.after(SPARKLE_MS, (cx) => { this.sparkTick = false; cx.notify(); });
  }

  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    const spark = a.address && this.sparks?.get(a.address);
    // きらめきは Nerd Font の字形で、UI のフォントには無いので端末のフォントで描く
    if (spark !== undefined) return div().w(13).h(14).flex_none().flex().items_center().justify_center()
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent)
      .child(SPARKLE[Math.floor((Date.now() - spark) / SPARKLE_MS)] ?? " ");
    if (a.status === "working") return div().size(7).mx(3).flex_none().rounded(4).bg(t.working).loop("opacity", breath(a.address));
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(999).bg(t.blocked + "26").text_size(11).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(999).bg(t.blocked + "26").text_size(11).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    const before = this.listed;
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.sparkle(before, list, now, cx);
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.accent))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const row = (a, i, subs = []) => {
      const pic = icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .relative()
          .h(26)
          .mx(6)
          .px(2)
          .rounded(8)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)))
          .children(jumpBadge(`agent:${a.address}`));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.accent))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      // 名前と並べると、細い欄では後ろの部分が見えないまま名前を削る。名前の幅は melt が測った文字の幅で見る
      const zoom = settings().zoom ?? 1;
      const room = this.rooms.get(a.address);
      const nameWidth = meltSizes.get(`ag-${a.address}-name`)?.full;
      const withMore = full && Boolean(more) && room !== undefined && nameWidth !== undefined
        && room - Math.min(nameWidth, 120 * zoom) - 5 * zoom >= DETAIL_MIN * zoom;
      return h_flex()
        .id(`ag-${a.address}`)
        .relative()
        .pl(16)
        .pr(8)
        .h(28)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .child(wash(`ag-${a.address}-selected`, t.selected, a.focused, 8))
        .child(wash(`ag-${a.address}-hover`, t.hover, !a.focused && this.hovered === a.address, 8))
        .when(a.focused, (el) => el.child(petal(t)))
        .cursor_pointer()
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(h_flex().id(`ag-${a.address}-text`).flex_1().min_w(0).gap(5).items_center()
          .on_size_change((size, cx) => {
            if (Math.abs((this.rooms.get(a.address) ?? -1) - size.width) <= 0.5) return;
            this.rooms.set(a.address, size.width);
            cx.notify();
          })
          .child(melt(`ag-${a.address}-name`, name).max_w(withMore ? 120 : 200).text_color(idle ? t.muted : t.foreground))
          .when(withMore, el => el.child(melt(`ag-${a.address}-more`, `\u00b7 ${more}`).flex_1().text_color(t.dim))))
        .when(Boolean(machine), el => el.child(div().text_size(11).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned))
        .children(jumpBadge(`agent:${a.address}`));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .mt(11)
            .h(30)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11).font_medium().text_color(t.dim).child("Agents"))
            .child(
              div()
                .id("ag-sort")
                .size(26)
                .flex()
                .items_center()
                .justify_center()
                .rounded(8)
                .hover((s) => s.bg(t.hover))
                // hover の text_color は子の svg に届かない (herdr-app 0.1.20) ので、触れているボタンを覚えて svg に色を付ける
                .on_hover((on, cx) => { if (on) this.hot = "ag-sort"; else if (this.hot === "ag-sort") this.hot = null; cx.notify(); })
                .on_click(() => openOverlay({ mod: "wez-agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14).text_color(this.hot === "ag-sort" ? t.accent : t.dim)),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("hover").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .size(26)
                .flex()
                .items_center()
                .justify_center()
                .rounded(8)
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.accent))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
