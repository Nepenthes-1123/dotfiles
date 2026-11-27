// WezTerm の右ステータス (status.lua) と、キーテーブル・LEADER 操作の受け皿。
// レイアウトの下部バーに置く。keys.json から次のコマンドを受け取る:
//   wez-status.resize           ペーンリサイズモード (WezTerm の key_tables.resize_pane)
//   wez-status.worktree-new     新規ワークツリー (herdr の prefix+shift+g 相当)
//   wez-status.worktree-open    既存ワークツリーを開く
//   wez-status.worktree-remove  ワークツリーを削除
// リサイズモード中は h/j/k/l・矢印でペーンの境界を動かし、Esc・Enter・Ctrl+C で抜ける。

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, openOverlay, spaces, panes, nextCommand } from "herdr";

// colors.lua の配色
const FADE = ["#8a3375", "#9f377e", "#b33c86", "#c54390", "#d64b9f", "#e55ea8", "#f071b5"];
const TEXT = "#fee6ee";
const MODE = { NORMAL: "#cbb6ff", RESIZE: "#f59574" };
const STEP = 20; // px。WezTerm の AdjustPaneSize 1 セルの代わり
const DIRS = { h: "left", left: "left", l: "right", right: "right", k: "up", up: "up", j: "down", down: "down" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function clock() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${DAYS[d.getDay()]}`;
}

export default class WezStatus extends View {
  init(_props, cx) {
    this.mode = "NORMAL";
    this.handle = cx.focus_handle();
    cx.timer.every(1000, (cx) => cx.notify());
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        this.command(String(command).split(":")[0]);
        cx.notify();
      }
    });
  }

  command(name) {
    if (name === "resize") {
      this.mode = "RESIZE";
      this.handle.focus();
    } else if (name.startsWith("worktree-")) {
      this.worktree(name.slice("worktree-".length));
    }
  }

  // herdr-app の New worktree / Open worktree と同じ開き方
  worktree(action) {
    const pane = panes().find((p) => p.focused);
    const space = spaces().find((s) => s.active);
    if (!space) return;
    const size = action === "new" ? { width: 460, height: 280 } : { width: 560, height: 480 };
    openOverlay({ mod: "worktree", kind: "dialog", ...size, props: { space: space.id, folder: pane?.cwd ?? undefined, action } });
  }

  // キーボードを、選択中のペーンに戻す
  leave() {
    this.mode = "NORMAL";
    const pane = panes().find((p) => p.focused);
    if (pane) run("pane.focus", { pane: pane.pane });
  }

  key(e, cx) {
    if (this.mode !== "RESIZE") return;
    const k = e.key;
    if (k === "escape" || k === "enter" || (k === "c" && e.modifiers.control)) {
      this.leave();
    } else if (DIRS[k] && !e.modifiers.control && !e.modifiers.alt) {
      run("pane.resize", { direction: DIRS[k], px: STEP });
    } else {
      return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const cell = (bg, fg, text) => div().h_full().px(10).flex().items_center().bg(bg).text_color(fg).child(text);
    return h_flex()
      .id("wez-status")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .justify_end()
      .text_size(12)
      .child(cell(FADE[0], MODE[this.mode], this.mode.padEnd(6, " ")))
      .child(cell(FADE[1], TEXT, clock()));
  }
}
