// herdr TUI の Go to (prefix+g「search agents and terminals」) の代わり。WezTerm では LEADER s がこれを開いていた。
// エージェントとペーンの端末を 1 つの一覧にし、名前・場所・状態の言葉 (blocked・needs・working・done・idle など) で絞り込む。
// 同梱の picker はスペースとタブの一覧で、状態の言葉では絞り込めないため別に作る。

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, panes, spaces, run, theme, props, closeOverlay } from "herdr";

const RANK = { blocked: 0, done: 1, working: 2, idle: 3, unknown: 4 };
// 画面に出す言葉 (needs you・finished) でも引けるようにする
const WORDS = { blocked: "blocked needs you", done: "done finished", working: "working", idle: "idle", unknown: "unknown" };
const LABEL = { blocked: "needs you", done: "finished" };
const VISIBLE = 12;
const ROW = 40;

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
    this.at = 0;
    this.input = InputState.new({ placeholder: "Search agents and terminals (name, space, blocked, working…)" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.go(this.rows()[this.at]));
    this.input.focus();
    this.handle = cx.focus_handle();
  }

  rows() {
    const words = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    return entries().filter((e) => {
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

  glyph(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (!status) return div().w(12).flex_none().text_color(t.dim).child("›");
    return div().w(12).flex_none().text_color(t[status] ?? t.dim).child(status === "idle" ? "○" : "●");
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
        .mx(4)
        .px(10)
        .h(ROW)
        .flex_none()
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(e))
        .child(this.glyph(t, e.status))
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
        if (k === "escape") return this.close();
        if (rows.length && (k === "down" || (k === "n" && e.modifiers.control))) this.at = (this.at + 1) % rows.length;
        else if (rows.length && (k === "up" || (k === "p" && e.modifiers.control))) this.at = (this.at + rows.length - 1) % rows.length;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…")).child(div().text_size(11).text_color(t.dim).child(`${rows.length}`)))
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .h(Math.max(1, shown.length) * ROW)
          .flex_none()
          .children(shown.map(row))
          .when(rows.length === 0, (el) => el.child(div().px(14).py(10).text_color(t.dim).child("No matching agents or terminals."))),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("↑↓ choose · ↵ go · esc close"));
  }
}
