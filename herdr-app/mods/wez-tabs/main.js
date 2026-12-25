// herdr-app 0.1.18 の同梱 tabs mod (Apache-2.0) を `mod.clone` で複製し、WezTerm の
// window_decorations = "RESIZE" に合わせたもの。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - Windows と Linux で描いていた最小化・最大化・閉じるのボタンを描かない
//     (Alt+F4・Win+↑↓・タブバーのダブルクリックで代わりになる)
//   - LEADER f のラベルジャンプのラベルを、タブの左端に描く
//   - ズーム中のタブの印を「 Z」から Nerd Font の虫眼鏡 (WezTerm の 🔍) にする
//   - タブとパネルのボタンをピル形にし、選んだタブを枠と raised ではなく selected で色づける (DESIGN.md)
//   - ボタンに触れたときの文字色を foreground から accent にする (DESIGN.md の「反応と動き」)
//   - エージェントが終わった瞬間に、タブの状態の印の場所で星をまたたかせる (DESIGN.md のきらめき)
//   - 文字の大きさを DESIGN.md の 11・12・13・15 にそろえる
//   - アイコンのボタンを DESIGN.md (26 の正方形・角丸 8、触れると文字が accent) にそろえる
//   - 小さなバッジと状態の印を DESIGN.md (バッジはピル形、印は丸 7・線の丸・明滅する丸) にそろえる
//   - タブの背景 (hover・selected) を、色の層の opacity の transition でゆっくり変える (DESIGN.md の「反応と動き」)
//   - 入りきらない名前を「…」で切らず、見えている末尾をだんだん薄くして消す (DESIGN.md の「形」)
//   - 閉じるボタンを tab.close から undo-close.close-tab にする (閉じたタブを戻せるようにする)
//   - 閉じるボタンの場所をすべてのタブに取り、選んだタブと触れているタブにだけ見せる
//   - 右クリックのメニューを、閉じるときに undo-close を通す wez-menu にする
//   - 入りきらないタブのスクロールバーを出さない (タブに重なり、つかむとタブのドラッグになる)。横のホイールでスクロールする
//   - タブをドラッグしている間、入る場所に線を出し、動かすタブを薄くする

import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings } from "herdr";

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

const SPARK = "\u{f0ae2}";
const SPARKLE = [SPARK, SPARK, "\u00b7", " "];
const SPARKLE_MS = 320;

// LEADER f のラベル。wez-status が shared("jump") に { labels: { "<種類>:<id>": "a" }, typed } を置く。
// 打ちかけのラベルに合わないものは出さない。行の作りを変えないよう、左端に重ねて描く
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

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init() {
    this.pressed = null;
    this.over = null;
    this.sizes = new Map(); // tab-<id> と tab-scroll -> 前の大きさ。変わったときだけ選んでいるタブへ戻す
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.sparks = new Map();
  }

  // wez-agents と同じく、frames は途中の絵から始まるので使わず、終わった時刻から絵を選んで描き直す
  sparkle(before, now, cx) {
    if (before) for (const [id, status] of this.statuses) if (before.get(id) === "working" && (status === "done" || status === "idle")) this.sparks.set(id, now);
    for (const [id, at] of this.sparks) if (now - at >= SPARKLE.length * SPARKLE_MS) this.sparks.delete(id);
    if (!this.sparks.size || this.sparkTick) return;
    this.sparkTick = true;
    cx.timer.after(SPARKLE_MS, (cx) => { this.sparkTick = false; cx.notify(); });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    // 横のホイール (Shift+ホイールを含む) はタブの列のスクロールに任せる
    if (e.modifiers?.shift || Math.abs(e.delta.x) > Math.abs(e.delta.y)) return;
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // herdr-app 0.1.21 は大きさが変わらなくても知らせてくる (スクロールの後など)。そのたびに戻すと、
  // 横にスクロールしても選んでいるタブへ引き戻される
  resized(key, size) {
    const last = this.sizes.get(key);
    if (last && Math.abs(last.width - size.width) < 0.5 && Math.abs(last.height - size.height) < 0.5) return false;
    this.sizes.set(key, size);
    return true;
  }

  render(cx) {
    const t = theme();
    const before = this.statuses;
    this.statuses = new Map(spaces().flatMap(p => p.tabs.map(tab => [tab.id, tab.status])));
    this.sparkle(before, Date.now(), cx);
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const dragging = this.pressed !== null && this.over !== null && this.over !== this.pressed;
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.accent))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      const spark = this.sparks.get(c.id);
      return h_flex().id(`tab-${c.id}`).relative().h(29).px(12).gap(7).rounded(999).items_center().flex_none().text_size(13)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((size, cx) => { if (!this.resized(`tab-${c.id}`, size)) return; this.scroll.scroll_to_item(active); cx.notify(); }))
        .text_color(c.active ? t.foreground : t.muted)
        .child(wash(`tab-${c.id}-selected`, t.selected, c.active, 999))
        .child(wash(`tab-${c.id}-hover`, t.hover, !c.active && this.hotTab === c.id, 999))
        .when(dragging && this.pressed === i, el => el.opacity(0.5))
        .when(dragging && this.over === i && this.pressed !== i, el => el.child(div().absolute().top(4).bottom(4).w(2).rounded(1).bg(t.accent)
          // tab.move は相手のタブの位置へ入れるので、右へ動かすと相手の後ろ、左へ動かすと相手の前に入る
          .when(this.pressed < i, line => line.right(-3))
          .when(this.pressed > i, line => line.left(-3))))
        .on_hover((on, cx) => { if (on) this.hotTab = c.id; else if (this.hotTab === c.id) this.hotTab = null; cx.notify(); })
        .on_mouse_move((e, cx) => {
          if (this.pressed === null) return;
          // タブバーの外で放したドラッグは知らせが来ないので、ボタンが離れていれば終わったとみなす
          const over = e.pressed_button === "left" ? i : null;
          if (over === null) this.pressed = null;
          if (this.over !== over) { this.over = over; cx.notify(); }
        })
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; this.over = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.pressed; this.pressed = null; this.over = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
          cx.notify();
        })
        // メニューが前に出ると、Esc で閉じたあとにポインタが離れた知らせが来ず、触れた色が残る。開くときに消しておく
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.hotTab = null; this.hot = null; cx.notify(); openOverlay({ mod: "wez-menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(melt(`tab-${c.id}-name`, name).max_w(170))
        // UI のフォントには Nerd Font の字形が無いので、この字だけターミナルのフォントで描く
        .when(c.zoomed, el => el.child(div().flex_none().font_family(settings().font_family ?? "JetBrains Mono").child("\uf002")))
        // 星は Nerd Font の字形なので、虫眼鏡と同じく端末のフォントで描く
        .when(spark !== undefined, el => el.child(div().w(13).h(14).flex_none().flex().items_center().justify_center()
          .font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent)
          .child(SPARKLE[Math.floor((Date.now() - spark) / SPARKLE_MS)] ?? " ")))
        .when(spark === undefined && c.status === "working", el => el.child(div().size(7).rounded(999).bg(t.working).loop("opacity", breath(c.id))))
        .when(spark === undefined && (c.status === "blocked" || c.status === "done"), el => el.child(div().size(7).rounded(999).bg(t[c.status])))
        // hover の text_color は子の svg に届かない (herdr-app 0.1.20) ので、触れているボタンを覚えて svg に色を付ける
        // 選んだタブにだけ置くと、選んだ瞬間にタブの幅が変わり、ダブルクリックの 2 回目が出てきたボタンに当たって
        // タブを閉じてしまう。場所はどのタブにも取り、見えないあいだは押せないようにする
        .child(div().id(`close-${c.id}`).size(18).flex_none().flex().items_center().justify_center().rounded(4)
          .when(c.active || this.hotTab === c.id, el => el.hover(s => s.bg(t.hover)).on_hover((on, cx) => { if (on) this.hot = `close-${c.id}`; else if (this.hot === `close-${c.id}`) this.hot = null; cx.notify(); }).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run(`undo-close.close-tab:${c.id}`); })
            .child(svg("mods/pane/close.svg").size(12).text_color(this.hot === `close-${c.id}` ? t.accent : t.dim))))
        .children(jumpBadge(`tab:${c.id}`));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(10).gap(5).flex_none().items_center().rounded(999)
        .text_size(12).bg(on ? t.selected : "#00000000").text_color(on ? t.foreground : t.muted)
        .when(!on, el => el.hover(s => s.bg(t.hover).text_color(t.accent))).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.over = null; cx.notify(); })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scroll().track_scroll(this.scroll)
        .on_size_change((size, cx) => { if (active >= 0 && this.resized("tab-scroll", size)) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")));
  }
}
