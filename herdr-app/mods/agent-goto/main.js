// herdr TUI の Go to (prefix+g「search agents and terminals」) の代わり。WezTerm では LEADER s がこれを開いていた。
// エージェントとペーンの端末を 1 つの一覧にし、TUI と同じく、開いた直後は一覧の操作
// (j/k・←→ でスペース・a/b/w/i/d で状態の絞り込み)、/ で文字の検索に入る。
// 検索は名前・場所・状態の言葉 (blocked・needs・working・done・idle など) で引ける。
// 同梱の picker はスペースとタブの一覧で、状態では絞り込めないため別に作る。

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, panes, spaces, run, theme, props, closeOverlay, settings } from "herdr";

// 同じ周期でそろって明滅すると機械的に見えるので、印ごとに速さを変える。描き直しで変わらないよう ID から決める
function breath(key) {
  let h = 0;
  for (const ch of String(key ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { from: 0.3, to: 1, period: 3500 + (h % 2001) };
}

const RANK = { blocked: 0, done: 1, working: 2, idle: 3, unknown: 4 };
// 画面に出す言葉 (needs you・finished) でも引けるようにする
const WORDS = { blocked: "blocked needs you", done: "done finished", working: "working", idle: "idle", unknown: "unknown" };
const LABEL = { blocked: "needs you", done: "finished" };
// 一覧モードの絞り込みキー (TUI の a/b/w/i/d)
const FILTERS = [["a", null, "all"], ["b", "blocked", "blocked"], ["w", "working", "working"], ["i", "idle", "idle"], ["d", "done", "done"]];
const VISIBLE = 12;
const ROW = 44;

// 選んでいる行の花びら (DESIGN.md の選択の印)。Nerd Font の字形で UI のフォントには無いので端末のフォントで描き、
// 行の作りを変えないよう左の余白に重ねる
const petal = (t) => div().absolute().left(3).top(0).bottom(0).flex().items_center()
  .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent).child("\u{f1885}"));

function entries() {
  const tabs = new Map();
  for (const s of spaces()) for (const tab of s.tabs ?? []) tabs.set(tab.id, [s.name, tab.name]);
  const list = agents().map((a) => ({
    terminal: a.address,
    status: a.status ?? "unknown",
    name: a.title || a.program?.name || a.app || a.address,
    what: a.program?.name || a.app || "agent",
    where: [a.space_name, a.tab_name].filter(Boolean).join(" · "),
    focused: a.focused,
    seq: a.seq ?? 0,
  }));
  const seen = new Set(list.map((e) => e.terminal));
  for (const p of panes()) {
    if (!p.terminal || seen.has(p.terminal)) continue;
    list.push({
      terminal: p.terminal,
      status: null,
      name: p.title || p.program?.name || p.terminal,
      what: "terminal",
      where: (tabs.get(p.tab) ?? []).filter(Boolean).join(" · "),
      cwd: p.cwd ?? "",
      focused: p.focused,
      seq: 0,
    });
  }
  return list.sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || b.seq - a.seq);
}

export default class AgentGoto extends View {
  init(_props, cx) {
    this.filter = "";
    this.state = null; // a/b/w/i/d で選んだ状態。null はすべて
    this.searching = false;
    this.at = 0;
    this.input = InputState.new({ placeholder: "/ search agents and terminals" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.go(this.rows()[this.at]));
    // 検索欄をクリックしたときも、打った文字を絞り込みのキーとして取らない
    this.input.on("focus", (_e, cx) => { this.searching = true; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  rows() {
    const words = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    return entries().filter((e) => {
      if (this.state && e.status !== this.state) return false;
      const text = `${e.name} ${e.what} ${e.where} ${e.cwd ?? ""} ${e.status ? WORDS[e.status] ?? e.status : "terminal shell"}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  go(e) {
    if (!e) return;
    this.close();
    if (e.status) run("agent.focus", { terminal: e.terminal });
    else run("pane.focus", { terminal: e.terminal });
  }

  // 一覧モードのキー。文字は検索欄ではなく操作に使う
  browseKey(e, rows) {
    const k = e.key;
    const filter = FILTERS.find(([key]) => key === k);
    if (filter && !e.modifiers.control && !e.modifiers.alt) {
      this.state = filter[1];
      this.at = 0;
    } else if (k === "/") {
      this.searching = true;
      this.input.focus();
    } else if (k === "enter") {
      this.go(rows[this.at]);
    } else if (rows.length && (k === "down" || k === "j")) {
      this.at = (this.at + 1) % rows.length;
    } else if (rows.length && (k === "up" || k === "k")) {
      this.at = (this.at + rows.length - 1) % rows.length;
    } else if (rows.length && (k === "right" || k === "left")) {
      this.at = this.nextSpace(rows, k === "right" ? 1 : -1);
    } else {
      return false;
    }
    return true;
  }

  // ←→: 場所 (スペース) が今の行と違う、次 (前) の行へ。前へ行くときはそのスペースの先頭に止まる
  nextSpace(rows, step) {
    const n = rows.length;
    const space = (i) => rows[i].where.split(" · ")[0];
    const here = space(this.at);
    let i = this.at;
    do i = (i + step + n) % n; while (i !== this.at && space(i) === here);
    if (step < 0) while ((i - 1 + n) % n !== this.at && space((i - 1 + n) % n) === space(i)) i = (i - 1 + n) % n;
    return i;
  }

  glyph(t, status, key) {
    if (status === "working") return h_flex().w(12).flex_none().justify_center().child(div().size(7).rounded(999).bg(t.working).loop("opacity", breath(key)));
    if (!status) return div().w(12).flex_none().text_color(t.dim).child("›");
    const dot = div().size(7).rounded(999);
    return h_flex().w(12).flex_none().justify_center()
      .child(status === "idle" ? dot.border(1.5).border_color(t.idle) : dot.bg(t[status] ?? t.dim));
  }

  render() {
    const t = theme();
    const rows = this.rows();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    // 選択中の行が見える範囲だけを描く (矢印キーで一覧の外に出ないように)
    let start = Math.min(this.start ?? 0, Math.max(0, rows.length - VISIBLE));
    if (this.at < start) start = this.at;
    if (this.at >= start + VISIBLE) start = this.at - VISIBLE + 1;
    this.start = start;
    const shown = rows.slice(start, start + VISIBLE);
    const row = (e, i) => {
      const on = start + i === this.at;
      return h_flex()
        .id(`goto-${e.terminal}`)
        .relative()
        .mx(4)
        .pl(16)
        .pr(10)
        .h(ROW)
        .flex_none()
        .rounded(8)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected).child(petal(t)))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.go(e))
        .child(this.glyph(t, e.status, e.terminal))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(div().truncate().text_color(t.foreground).when(e.focused, (d) => d.font_semibold()).child(e.name))
            .child(div().truncate().text_size(11).text_color(t.dim).child(e.where || e.cwd || "")),
        )
        .when(Boolean(LABEL[e.status]), (el) => el.child(div().flex_none().text_size(11).text_color(t[e.status]).child(LABEL[e.status])))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(e.what));
    };
    return v_flex()
      .id("agent-goto")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (!this.searching) {
          if (k === "escape") return this.close();
          if (!this.browseKey(e, rows)) return;
        } else if (k === "escape") {
          this.searching = false;
          this.handle.focus();
        } else if (rows.length && (k === "down" || (k === "n" && e.modifiers.control))) {
          this.at = (this.at + 1) % rows.length;
        } else if (rows.length && (k === "up" || (k === "p" && e.modifiers.control))) {
          this.at = (this.at + rows.length - 1) % rows.length;
        } else {
          return;
        }
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .items_center()
          .gap(4)
          .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…"))
          .children(FILTERS.map(([key, state, label]) =>
            div()
              .id(`goto-filter-${key}`)
              .px(6)
              .py(2)
              .rounded(999)
              .text_size(11)
              .cursor_pointer()
              .text_color(this.state === state ? t.foreground : t.dim)
              .when(this.state === state, (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.state = state; this.at = 0; cx.notify(); })
              .child(`${key} ${label}`))),
      )
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(this.searching ? t.accent : t.border)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .h(Math.max(1, shown.length) * ROW)
          .flex_none()
          .children(shown.map(row))
          .when(rows.length === 0, (el) => el.child(div().px(14).py(10).text_color(t.dim).child("No matching agents or terminals."))),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child(this.searching
        ? "type · ↑↓/ctrl+n/p move · ↵ open · esc back"
        : `↑↓/j/k rows · ←→ space · / search · a/b/w/i/d filter · ↵ open · esc close · ${rows.length}`));
  }
}
