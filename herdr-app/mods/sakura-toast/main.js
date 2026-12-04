// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.
//
// herdr-app 0.1.20 の同梱 toast mod (Apache-2.0) を複製し、DESIGN.md の「通知はふわっと現れて、ふわっと消える」に合わせたもの。
// レイアウトの `"toast": "sakura-toast"` で同梱版の代わりに使う。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - 現れるときと消えるときに、透明度をゆっくり変える
//   - 消える時刻を herdr-app に任せず、自分で薄くしてから閉じる
//   - アイコンの無い通知の頭の点を、Nerd Font の花にする

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, settings } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const FLOWER = "\u{f1885}";
// 0.26 秒では出入りしたことに気づかなかった
const FADE_IN_MS = 700;
const FADE_OUT_MS = 1000;
// timeout の無い通知を herdr-app 0.1.20 が閉じるまでの時間 (測って約 5 秒)。props には来ないので、
// これより遅く閉じようとすると、薄くなる前に herdr-app に消される
const DEFAULT_TIMEOUT = 5000;

export default class Toast extends View {
  // 通知の props は init の引数には来ず (null)、props() にだけ来る
  init(_p, cx) {
    const p = props() ?? {};
    // 最初の描画の透明度は動かないので、0 で一度描いてから 1 にして現れる動きにする
    this.shown = false;
    cx.timer.after(16, (cx) => { this.shown = true; cx.notify(); });
    const timeout = p.timeout ?? DEFAULT_TIMEOUT;
    if (timeout > 0 && p.overlay) {
      cx.timer.after(Math.max(0, timeout - FADE_OUT_MS), (cx) => { this.shown = false; cx.notify(); });
      cx.timer.after(timeout, () => closeOverlay(p.overlay));
    }
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(12))
      .when(!p.fitHeight, (el) => el.size_full())
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .opacity(this.shown ? 1 : 0)
      .transition("opacity", { duration: this.shown ? FADE_IN_MS : FADE_OUT_MS, easing: "ease-in-out" })
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      // 花は Nerd Font の字形で、UI のフォントには無いので端末のフォントで描く
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().flex_none().font_family(settings().font_family ?? "JetBrains Mono").text_size(15).text_color(t[DOT[p.level] ?? "accent"]).child(FLOWER))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(p.body), (el) => el.child(text(p.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.accent))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      );
  }
}
