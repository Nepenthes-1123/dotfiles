// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "wez-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.
//
// herdr-app 0.1.18 の同梱 pane mod (Apache-2.0) を `mod.clone` で複製したもの。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - LEADER f のラベルジャンプのラベルを左端に描く
//   - ボタンの絵は同梱の mods/pane/ のものを使う (複製に絵を持たせず、dotfiles に置かないため)
//   - ボタンに触れたときの文字色を foreground から accent にする (DESIGN.md の「反応と動き」)
//   - 文字の大きさを DESIGN.md の 11・12・13・15 にそろえる
//   - アイコンのボタンを DESIGN.md (26 の正方形・角丸 8、触れると文字が accent) にそろえる
//   - 小さなバッジと状態の印を DESIGN.md (バッジはピル形、印は丸 7・線の丸・明滅する丸) にそろえる
//   - フォーカスのあるペーンの見出しに、上端から消えていく赤みを、opacity の transition でゆっくり出す。
//     マウスが乗った見出しには半分の濃さで出し、作業中は濃さをゆっくり上下させる (DESIGN.md の「反応と動き」)
//   - 閉じるボタンを pane.close から undo-close.close にする (閉じたペーンを戻せるようにする)

import { View, div, svg, image, Background, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared } from "herdr";

// 同じ周期でそろって明滅すると機械的に見えるので、印ごとに速さを変える。描き直しで変わらないよう ID から決める
function breath(key) {
  let h = 0;
  for (const ch of String(key ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { from: 0.3, to: 1, period: 3500 + (h % 2001) };
}

// 背景のグラデーションは transition で動かせないので、グラデーションを描いた層の opacity を動かす
const BLUSH = "#f199ab";
const blushRect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
// transition と loop を同じ層に掛けると取り合うので、息をする層を内側に分ける
function blush(key, level, bottom, breathe) {
  return div().id(key).absolute().left(0).right(0).top(0).bottom(0)
    .opacity(level).transition("opacity", { duration: level > 0 ? 1000 : 1600, easing: "ease-in-out" })
    .child(div().id(`${key}-breath`).absolute().top(0).left(0).size_full()
      .when(Boolean(breathe), el => el.loop("opacity", breathe))
      .child(globalThis.window.paint_path(blushRect, Background.linear_gradient(bottom ? 0 : 180, `${BLUSH}40`, `${BLUSH}00`))
        .absolute().top(0).left(0).size_full()));
}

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

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .size(26)
      .flex()
      .items_center()
      .justify_center()
      .rounded(8)
      .hover((s) => s.bg(t.hover))
      // hover の text_color は子の svg に届かない (herdr-app 0.1.20) ので、触れているボタンを覚えて svg に色を付ける
      .on_hover((on, cx) => { if (on) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14).text_color(this.hot === id ? t.accent : t.dim));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .child(blush(`pane-blush-${pane}`, p.focused ? 1 : this.hovered ? 0.5 : 0, bottom,
        p.focused && st === "working" ? { ...breath(p.terminal ?? pane), from: 0.55 } : null))
      .on_hover((hovered, cx) => { this.hovered = hovered; if (!hovered) this.hot = null; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(div().size(7).flex_none().rounded(4).bg(t.working).loop("opacity", breath(p.terminal ?? pane))))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(999).bg(t.blocked + "26").text_size(11).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", `undo-close.close:${pane}`, {})))
      .children(jumpBadge(`pane:${pane}`));
  }
}
