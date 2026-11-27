// WezTerm の右ステータス (status.lua) と、LEADER・キーテーブル操作の受け皿。
// レイアウトの下部バーに置く。keys.json から次のコマンドを受け取る:
//   wez-status.leader           LEADER モード (WezTerm の leader)。次の 1 キーを leader.json で引く
//   wez-status.resize           ペーンリサイズモード (WezTerm の key_tables.resize_pane)
//   wez-status.worktree-new     新規ワークツリー (herdr の prefix+shift+g 相当)
//   wez-status.worktree-open    既存ワークツリーを開く
//   wez-status.worktree-remove  ワークツリーを削除
//   wez-status.sidebar          サイドバーを細いレールと元の幅で切り替える (herdr の compact 表示相当)
//   wez-status.anim             左下のアニメーション (sd-anim mod) の表示を切り替える (WezTerm の toggle-bg-image)
// リサイズモード中は h/j/k/l・矢印でペーンの境界を動かし、Esc・Enter・Ctrl+C で抜ける。
//
// LEADER を keys.json の連続キー ("ctrl-space s") で書かないのは、GPUI が待っている途中の状態を
// mod から読めず LEADER の表示が出せないのと、待ち時間が 1 秒固定で変えられないため。

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, openOverlay, closeOverlay, spaces, panes, nextCommand, layout, shared, setShared, window, appHome, checking, readTextFile, watchFolder, notify, commands } from "herdr";
import * as fs from "fs/promises";

// colors.lua の配色
const FADE = ["#8a3375", "#9f377e", "#b33c86", "#c54390", "#d64b9f", "#e55ea8", "#f071b5"];
const TEXT = "#fee6ee";
const MODE = { NORMAL: "#cbb6ff", RESIZE: "#f59574", LEADER: "#f59574" };
const STEP = 20; // px。WezTerm の AdjustPaneSize 1 セルの代わり
const DIRS = { h: "left", left: "left", l: "right", right: "right", k: "up", up: "up", j: "down", down: "down" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SELF = "wez-status.";
const DIR = `${appHome()}/mods/wez-status`;
const LEADER_FILE = `${DIR}/leader.json`;
const DEFAULT_TIMEOUT = 2000;
// image() はアプリのフォルダからの相対パスしか読まない (絶対パスと .. は拒否される) ため、
// dot.sh (herdr_app_assets_link) が非公開素材へのリンクを assets/ に張っている。大きさと濃さは background.lua と同じ
const ANIM = { path: "assets/sd_animation.webp", width: 150, height: 200, opacity: 0.4 };
const BOTTOM_BAR = 34; // layouts/wezterm.json の bottom-bar の高さ

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// 同梱の workspace-chrome mod の折りたたみボタンと同じ処理。キーから呼べるコマンドが無いため写している。
// 共有の値 (sidebar.width / sidebar.collapsed) も同じものを使い、ボタンと交互に使っても幅が揃うようにする
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// keys.json と同じ書き方の動作 ("name"・"name:値"・{ command, args }) を run() の形にする。
// "name:値" の値は、keys.json と同じくそのコマンドの最初の引数に入る
function parseAction(action) {
  if (action && typeof action === "object") return { name: String(action.command), args: action.args ?? {} };
  const text = String(action);
  const at = text.indexOf(":");
  if (at < 0) return { name: text, args: {} };
  const name = text.slice(0, at);
  const first = commands().find((c) => c.name === name)?.args[0]?.name;
  return { name, args: first ? { [first]: text.slice(at + 1) } : {} };
}

function clock() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${DAYS[d.getDay()]}`;
}

export default class WezStatus extends View {
  init(_props, cx) {
    this.mode = "NORMAL";
    this.handle = cx.focus_handle();
    this.leader = { timeout_ms: DEFAULT_TIMEOUT, keys: {} };
    cx.timer.every(1000, (cx) => cx.notify());
    // herdr-app check も init を実行するため、そのときはウィンドウを開かない
    if (!checking() && shared("sd-anim.shown") !== false) this.openAnim();
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        this.command(String(command).split(":")[0], cx);
        cx.notify();
      }
    });
    // leader.json は保存したらすぐ読み直す (mod の本体と違い、アプリの再起動を待たない)
    cx.spawn(async (cx) => {
      for (;;) {
        await this.loadLeader();
        cx.notify();
        await watchFolder(DIR);
      }
    });
  }

  async loadLeader() {
    try {
      const text = await readTextFile(LEADER_FILE);
      if (text == null) throw new Error("見つかりません");
      const parsed = JSON.parse(text);
      if (!parsed.keys || typeof parsed.keys !== "object") throw new Error('"keys" がありません');
      this.leader = { timeout_ms: Number(parsed.timeout_ms) || DEFAULT_TIMEOUT, keys: parsed.keys };
    } catch (error) {
      // 壊れたまま保存しても、直前に読めた割り当てで動き続ける
      notify({ title: "wez-status: leader.json を読めません", body: String(error?.message ?? error), level: "error" });
    }
  }

  command(name, cx) {
    if (name === "leader") {
      this.enter("LEADER");
      this.leaderTimer?.cancel();
      this.leaderTimer = cx.timer.after(this.leader.timeout_ms, (cx) => {
        if (this.mode === "LEADER") this.leave();
        cx.notify();
      });
    } else if (name === "resize") {
      this.enter("RESIZE");
    } else if (name === "sidebar") {
      toggleSidebar();
    } else if (name === "anim") {
      this.toggleAnim();
    } else if (name.startsWith("worktree-")) {
      this.worktree(name.slice("worktree-".length));
    }
  }

  // キーボードをこの mod に取る。抜けるときは leave() かフォーカスを失ったとき (render を参照)
  enter(mode) {
    this.mode = mode;
    this.hadFocus = false;
    this.handle.focus();
  }

  // 素材が無い環境 (dotfiles-assets を clone していない) では何もしない。WezTerm の file_exists と同じ扱い
  async openAnim() {
    let found;
    try {
      found = await fs.exists(`${appHome()}/${ANIM.path}`);
    } catch (error) {
      notify({ title: "wez-status: アニメーションの素材を確認できません", body: String(error?.message ?? error), level: "error" });
      return;
    }
    if (!found) return;
    const sidebar = find(layout(), "sidebar");
    const left = sidebar && !sidebar.hidden ? (sidebar.size?.px ?? 0) : 0;
    // herdr の window() には大きさが無いため、GPUI の Window (グローバルの window) から読む
    const height = globalThis.window?.viewport_size?.().height ?? 800;
    this.animId = openOverlay({
      mod: "sd-anim", kind: "window", frame: "none", key: "sd-anim",
      width: ANIM.width, height: ANIM.height,
      at: { x: left + 8, y: height - BOTTOM_BAR - ANIM.height - 8 },
      props: { path: ANIM.path, width: ANIM.width, height: ANIM.height, opacity: ANIM.opacity },
    });
  }

  toggleAnim() {
    if (this.animId) {
      closeOverlay(this.animId);
      this.animId = null;
      setShared("sd-anim.shown", false);
    } else {
      setShared("sd-anim.shown", true);
      this.openAnim();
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
    this.leaderTimer?.cancel();
    const pane = panes().find((p) => p.focused);
    if (pane) run("pane.focus", { pane: pane.pane });
  }

  // LEADER の次の 1 キー。割り当てが無いキーと Esc は何もせずに抜ける
  leaderKey(e, cx) {
    const action = this.leader.keys[e.keystroke];
    this.leave();
    if (action == null) return;
    const { name, args } = parseAction(action);
    if (name.startsWith(SELF)) {
      this.command(name.slice(SELF.length), cx);
    } else {
      run(name, args);
    }
  }

  key(e, cx) {
    if (this.mode === "LEADER") {
      this.leaderKey(e, cx);
    } else if (this.mode === "RESIZE") {
      const k = e.key;
      if (k === "escape" || k === "enter" || (k === "c" && e.modifiers.control)) {
        this.leave();
      } else if (DIRS[k] && !e.modifiers.control && !e.modifiers.alt) {
        run("pane.resize", { direction: DIRS[k], px: STEP });
      } else {
        return;
      }
    } else {
      return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    // クリックやコマンドでフォーカスが外れると Esc を受け取れず、表示だけモードが残るため、
    // 一度フォーカスを得た後に失ったらモードを抜ける。focus() 直後はまだフォーカスが無いことがあるので、
    // 得る前の描画では抜けない
    if (this.mode !== "NORMAL") {
      if (this.handle.is_focused()) this.hadFocus = true;
      else if (this.hadFocus) this.mode = "NORMAL";
    }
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
