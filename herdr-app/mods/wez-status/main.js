// WezTerm の右ステータス (status.lua) と、LEADER・キーテーブル操作の受け皿。
// レイアウトの下部バーに置く。keys.json から次のコマンドを受け取る:
//   wez-status.leader           LEADER モード (WezTerm の leader)。次の 1 キーを leader.json で引く
//   wez-status.resize           ペーンリサイズモード (WezTerm の key_tables.resize_pane)
//   wez-status.worktree-new     新規ワークツリー (herdr の prefix+shift+g 相当)
//   wez-status.worktree-open    既存ワークツリーを開く
//   wez-status.worktree-remove  ワークツリーを削除
//   wez-status.sidebar          サイドバーを細いレールと元の幅で切り替える (herdr の compact 表示相当)
// サイドバーの縁をドラッグして 160px より狭くしたら、放したときにレールの幅まで畳む。
//   wez-status.copy             コピーモード (WezTerm の copy_mode)
//   wez-status.last-tab         今のスペースの最後のタブを選ぶ (WezTerm の ctrl-9)
//   wez-status.detach           herdr のデタッチ。端末は herdr-core で動き続ける。macOS ではウィンドウを閉じても
//                               アプリが残るため終了し、それ以外ではウィンドウを閉じる
//   wez-status.jump             ラベルジャンプ。今のタブのペイン・今のスペースのタブ・スペース・エージェントに
//                               ラベルを出し、打ったラベルの先へ移る。マシンの開閉と新しいスペースもラベルで選べる。ラベルは wez-pane・wez-tabs・gwt-spaces・
//                               wez-agents が shared("jump") を見て描く
//   wez-status.swap             今のタブのほかのペーンにラベルを出し、打ったラベルのペーンと今のペーンを入れ替える
//                               (WezTerm の PaneSelect の SwapWithActive)。ラベルは jump と同じく wez-pane が描く
//   wez-status.popup {argv}     argv を選択中のペーンのフォルダで起動し、画面の上に重ねて開く (herdr の type = "popup")。
//                               終わると閉じる。leader.json から引数付きで呼ぶ
// リサイズモード中は h/j/k/l・矢印でペーンの境界を動かし、Esc・Enter・Ctrl+C で抜ける。
// ジャンプモード中は Backspace で 1 文字戻し、Esc・合わないキーで抜ける。
// コピーモード中は h/j/k/l・矢印・0/$・g/G・Ctrl+B/F/U/D で動き、v (文字)・V (行) で選び始め、y でコピーして抜ける。
// Esc・q・Ctrl+C で何もせずに抜ける。herdr-app の選択のコマンドに単語の移動が無いので w/b/e は無い。
//
// LEADER を keys.json の連続キー ("ctrl-space s") で書かないのは、GPUI が待っている途中の状態を
// mod から読めず LEADER の表示が出せないのと、待ち時間が 1 秒固定で変えられないため。

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, openOverlay, closeOverlay, spaces, panes, agents, machines, focused, terminals, hc, nextCommand, layout, shared, setShared, window, appHome, readTextFile, watchFolder, notify, commands, settings, theme } from "herdr";

// 左手のホームポジションから順に割り振る
const JUMP_KEYS = "asdfghjklqwertyuiopzxcvbnm";
// キーボードをこの mod に取るコマンド
const MODES = new Set(["wez-status.jump", "wez-status.swap", "wez-status.resize", "wez-status.copy"]);
// コピーモードのキーと、terminal.adjust_selection の向き
const COPY_MOVES = { h: "left", left: "left", l: "right", right: "right", k: "up", up: "up", j: "down", down: "down", 0: "line_start", home: "line_start", $: "line_end", end: "line_end", pageup: "page_up", pagedown: "page_down" };
const STEP = 20; // px。WezTerm の AdjustPaneSize 1 セルの代わり
const DIRS = { h: "left", left: "left", l: "right", right: "right", k: "up", up: "up", j: "down", down: "down" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SELF = "wez-status.";
const DIR = `${appHome()}/mods/wez-status`;
const LEADER_FILE = `${DIR}/leader.json`;
const DEFAULT_TIMEOUT = 2000;
const POPUP_START_MS = 10000;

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
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : railWidth() });
}

const railWidth = () => window()?.platform === "macos" ? 76 : 44;

// 縁のドラッグで 160px より狭くすると、レールの表示のまま幅だけ広く残るため、放したらレールの幅まで畳む。
// ドラッグ中に畳むとドラッグとぶつかるので、放したとき (窓のどこで放しても届く on_window_mouse_up) に見る
function snapSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (width === undefined || !narrow() || Math.abs(width - railWidth()) < 0.5) return;
  setShared("sidebar.collapsed", true);
  run("layout.resize", { id: "sidebar", px: railWidth() });
}

// keys.json と同じ書き方の動作 ("name"・"name:値"・{ command, args }) を run() の形にする。
// "name:値" の値は、keys.json と同じくそのコマンドの最初の引数に入る。
// 文字列のまま渡すと space.select:1 の index が "1" になり、"no such space" で失敗するため、
// JSON として読める値 (数値など) はその型で渡す
function parseAction(action) {
  if (action && typeof action === "object") return { name: String(action.command), args: action.args ?? {} };
  const text = String(action);
  const at = text.indexOf(":");
  if (at < 0) return { name: text, args: {} };
  const name = text.slice(0, at);
  const first = commands().find((c) => c.name === name)?.args[0]?.name;
  return { name, args: first ? { [first]: parseValue(text.slice(at + 1)) } : {} };
}

function parseValue(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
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
    this.popups = new Map();
    this.jumps = new Map(); // ラベル -> [コマンド, 引数]
    // shared は保存されるため、ジャンプ中に落ちたときのラベルが次の起動に残らないよう消す
    if (shared("jump")) setShared("jump", null);
    cx.timer.every(1000, (cx) => {
      this.closeEndedPopups();
      cx.notify();
    });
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

  command(name, cx, args = {}) {
    if (name === "leader") {
      this.enter("LEADER");
      this.leaderTimer?.cancel();
      this.leaderTimer = cx.timer.after(this.leader.timeout_ms, (cx) => {
        if (this.mode === "LEADER") this.leave();
        cx.notify();
      });
    } else if (name === "resize") {
      this.enter("RESIZE");
    } else if (name === "copy") {
      this.copyStart();
    } else if (name === "last-tab") {
      const tabs = spaces().find((s) => s.active)?.tabs ?? [];
      if (tabs.length) run("tab.select", { id: tabs[tabs.length - 1].id });
    } else if (name === "jump") {
      this.jump();
    } else if (name === "swap") {
      this.swap();
    } else if (name === "sidebar") {
      toggleSidebar();
    } else if (name === "detach") {
      run(window()?.platform === "macos" ? "app.quit" : "window.close");
    } else if (name === "popup") {
      this.popup(args).catch((error) => notify({ title: "wez-status: popup を開けません", body: String(error?.message ?? error), level: "error" }));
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

  jump() {
    const all = spaces();
    const space = all.find((s) => s.active);
    const tab = space?.tabs?.find((t) => t.active);
    const targets = [
      ...panes().filter((p) => tab && p.tab === tab.id).map((p) => [`pane:${p.pane}`, "pane.focus", { pane: p.pane }]),
      ...(space?.tabs ?? []).map((t) => [`tab:${t.id}`, "tab.select", { id: t.id }]),
      ...all.map((s) => [`space:${s.id}`, "space.select", { id: s.id }]),
      ...this.machineTargets(all),
      ...agents().map((a) => [`agent:${a.address}`, "agent.focus", { terminal: a.address }]),
    ];
    this.label(targets, "JUMP");
  }

  swap() {
    const tab = spaces().find((s) => s.active)?.tabs?.find((t) => t.active);
    this.label(panes().filter((p) => tab && p.tab === tab.id && !p.focused).map((p) => [`pane:${p.pane}`, "pane.swap", { target: p.pane }]), "SWAP");
  }

  label(targets, mode) {
    if (targets.length === 0) return;
    // 1 文字と 2 文字を混ぜると、1 文字のラベルが 2 文字のラベルの打ち始めと区別できないため長さをそろえる
    const n = JUMP_KEYS.length;
    const name = (i) => (targets.length <= n ? JUMP_KEYS[i] : JUMP_KEYS[Math.floor(i / n) % n] + JUMP_KEYS[i % n]);
    this.jumps = new Map(targets.map(([, command, args], i) => [name(i), [command, args]]));
    this.typed = "";
    setShared("jump", { labels: Object.fromEntries(targets.map(([key], i) => [key, name(i)])), typed: "" });
    this.enter(mode);
  }

  // gwt-spaces はリモートのマシンがあるときだけ、マシンごとの見出し (開閉) と新しいスペースのボタンを出す
  machineTargets(all) {
    const remote = new Set([...all.map((s) => s.machine), ...machines().map((m) => m.name)].filter(Boolean));
    if (remote.size === 0) return [];
    return [null, ...[...remote].sort()].flatMap((m) => [
      [`machine:${m ?? ""}`, `gwt-spaces.fold:${m ?? ""}`, {}],
      [`new:${m ?? ""}`, "space.new", { machine: m ?? "" }],
    ]);
  }

  jumpKey(e) {
    const k = e.key;
    if (k === "backspace") {
      this.typed = this.typed.slice(0, -1);
    } else if (k.length === 1 && !e.modifiers.control && !e.modifiers.alt && !e.modifiers.platform) {
      this.typed += k.toLowerCase();
    } else {
      this.leave();
      return;
    }
    const hit = this.jumps.get(this.typed);
    if (hit) {
      this.leave();
      run(hit[0], hit[1]);
    } else if ([...this.jumps.keys()].some((label) => label.startsWith(this.typed))) {
      setShared("jump", { ...shared("jump"), typed: this.typed });
    } else {
      this.leave();
    }
  }

  // herdr-app にコピーモードは無く、選択のコマンドで組み立てる。カーソルは 1 文字の選択で表す。
  // キーボードはこの mod にあるため、端末は focused() ではなくペーンの側から決め、コマンドに明示して渡す
  copyStart() {
    const terminal = panes().find((p) => p.focused)?.terminal;
    if (!terminal) return;
    this.copy = { terminal, visual: null };
    run("terminal.select", { terminal, at: "cursor" });
    this.copySize(terminal).then(
      (size) => { if (this.copy?.terminal === terminal) this.copy.size = size; },
      (error) => notify({ title: "コピーモード: 端末の大きさを読めない", body: `${error}`, level: "warning" }),
    );
    this.enter("COPY");
  }

  // 端より先を select すると失敗してエラーのトーストが出るが、mod の API は端末の行数・列数を返さない
  async copySize(terminal) {
    const r = await hc(["get", terminal, "--json"]);
    if (r.code !== 0) throw new Error(`hc get ${terminal}: ${r.stderr.trim()}`);
    const { rows, cols } = JSON.parse(r.stdout);
    return { rows, cols };
  }

  copySelection() {
    return terminals().find((t) => t.address === this.copy.terminal)?.selection ?? null;
  }

  // 選択はコマンドの後で更新されるので、少し待ってから端に選び直す
  copyCollapseSoon(cx) {
    this.collapseTimer?.cancel();
    this.collapseTimer = cx.timer.after(50, () => {
      const end = this.copySelection()?.end;
      if (end && this.mode === "COPY" && !this.copy.visual) run("terminal.select", { terminal: this.copy.terminal, at: end });
    });
  }

  // 選択は select の後すぐには更新されないため、続けて打たれたキーは自分で覚えた位置から動かす
  copyCursor() {
    return this.copy.at ?? this.copySelection()?.end ?? null;
  }

  // 端を伸ばしてから縮めると、その間だけ範囲 (上下の移動では行の選択に見える) が描かれるため、
  // 行き先を数えて直接選ぶ。表示を追うのは adjust_selection だけなので、表示の外へ出るとき・
  // 行き先を数えられない移動 (行末・末尾・ページ)・端末の大きさを読み終える前は、端を伸ばしてから縮める
  copyMove(direction, times, cx) {
    const at = this.copy.visual ? null : this.copyCursor();
    const target = at && {
      left: [at.row, at.col - 1],
      right: [at.row, at.col + 1],
      up: [at.row - times, at.col],
      down: [at.row + times, at.col],
      line_start: [at.row, 0],
      home: [0, 0],
    }[direction];
    if (target && this.copyGo(target[0], target[1])) return;
    this.copy.at = null;
    for (let i = 0; i < times; i++) run("terminal.adjust_selection", { terminal: this.copy.terminal, direction });
    if (!this.copy.visual) this.copyCollapseSoon(cx);
  }

  copyGo(row, col) {
    const { terminal, size } = this.copy;
    if (!size) return false;
    // 行は履歴の先頭から数える。全画面のアプリ (scroll が null) には履歴が無く、画面の行数で終わる
    const scroll = panes().find((p) => p.terminal === terminal)?.scroll;
    const at = {
      row: Math.max(0, Math.min(row, (scroll ? scroll.total : size.rows) - 1)),
      col: Math.max(0, Math.min(col, size.cols - 1)),
    };
    if (scroll && (at.row < scroll.offset || at.row >= scroll.offset + scroll.len)) return false;
    this.copy.at = at;
    this.collapseTimer?.cancel();
    run("terminal.select", { terminal, at });
    return true;
  }

  // v と V。同じキーで選ぶのをやめ、今の端の 1 文字に戻す
  copyVisual(kind) {
    const end = this.copySelection()?.end;
    if (!end) return;
    const terminal = this.copy.terminal;
    if (this.copy.visual === kind) {
      this.copy.visual = null;
      this.copy.at = end;
      run("terminal.select", { terminal, at: end });
    } else {
      this.copy.visual = kind;
      run("terminal.select", { terminal, at: end, mode: kind === "line" ? "line" : "cell" });
    }
  }

  copyLeave(yank) {
    const terminal = this.copy.terminal;
    this.copy = null;
    this.collapseTimer?.cancel();
    // terminal.copy はキーボードのある端末を写すので、ペーンへ戻す leave() の後に出す
    this.leave();
    if (yank) run("terminal.copy");
    run("terminal.clear_selection", { terminal });
  }

  copyKey(e, cx) {
    // Shift 付きの文字が "G" で来るか "g" と shift で来るかを区別しない
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const control = e.modifiers.control;
    const shift = e.modifiers.shift || k !== e.key;
    const half = Math.max(1, Math.floor((panes().find((p) => p.terminal === this.copy.terminal)?.scroll?.len ?? 20) / 2));
    if (k === "escape" || k === "q" || (control && (k === "c" || k === "g"))) this.copyLeave(false);
    else if (k === "y" && !control) this.copyLeave(true);
    else if (k === "v" && !control) this.copyVisual(shift ? "line" : "cell");
    else if (k === "g" && !control) this.copyMove(shift ? "end" : "home", 1, cx);
    else if (control && k === "b") this.copyMove("page_up", 1, cx);
    else if (control && k === "f") this.copyMove("page_down", 1, cx);
    else if (control && k === "u") this.copyMove("up", half, cx);
    else if (control && k === "d") this.copyMove("down", half, cx);
    else if (COPY_MOVES[k] && !control) this.copyMove(COPY_MOVES[k], 1, cx);
    else return false;
    return true;
  }

  // herdr-app の New worktree / Open worktree と同じ開き方
  worktree(action) {
    const pane = panes().find((p) => p.focused);
    const space = spaces().find((s) => s.active);
    if (!space) return;
    const size = action === "new" ? { width: 560, height: 500 } : { width: 560, height: 480 };
    openOverlay({ mod: "gwt-worktree", kind: "dialog", ...size, props: { space: space.id, folder: pane?.cwd ?? undefined, action } });
  }

  // 端末を、タブのペーンにならないよう herdr の印 (herdr.space / herdr.tab) を付けずにコアで起動し、
  // そのアドレスをオーバーレイに置く。レイアウトを持つオーバーレイには Esc で閉じる割り当てが付かないため、
  // lazygit などに Esc が届く
  async popup(args) {
    const argv = Array.isArray(args.argv) ? args.argv.map(String) : [];
    if (argv.length === 0) throw new Error("argv がありません");
    const machine = spaces().find((s) => s.active)?.machine ?? null;
    const cwd = focused()?.cwd;
    const result = await hc([
      "run", "--bg", "--json", "--rm",
      ...(machine ? ["--on", machine] : []),
      ...(cwd ? ["--cwd", cwd] : []),
      "--", ...argv,
    ]);
    if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim());
    const address = JSON.parse(result.stdout).address;
    const terminal = machine && !address.includes("/") ? `${machine}/${address}` : address;
    const overlay = openOverlay({
      kind: "dialog",
      width: args.width ?? 0.95,
      height: args.height ?? 0.95,
      layout: { type: "column", children: [{ type: "block", content: { terminal } }] },
    });
    this.popups.set(terminal, { overlay, seen: false, started: Date.now() });
  }

  // 端末の一覧はコアから遅れて届くので、一度見えてから消えたら終わったとみなす。
  // 見えないまま時間が過ぎたら、Esc でも閉じられない空のオーバーレイが残らないよう閉じて知らせる
  closeEndedPopups() {
    for (const [terminal, popup] of this.popups) {
      const live = terminals().some((t) => t.address === terminal && t.state !== "finished");
      if (live) {
        popup.seen = true;
        continue;
      }
      if (!popup.seen && Date.now() - popup.started < POPUP_START_MS) continue;
      closeOverlay(popup.overlay);
      this.popups.delete(terminal);
      if (!popup.seen) notify({ title: "wez-status: popup の端末が見つかりません", body: terminal, level: "error" });
    }
  }

  // キーボードを、選択中のペーンに戻す
  leave() {
    this.mode = "NORMAL";
    if (shared("jump")) setShared("jump", null);
    this.leaderTimer?.cancel();
    const pane = panes().find((p) => p.focused);
    if (pane) run("pane.focus", { pane: pane.pane });
  }

  // LEADER の次の 1 キー。割り当てが無いキーと Esc は何もせずに抜ける
  leaderKey(e, cx) {
    const action = this.leader.keys[e.keystroke];
    const { name, args } = action == null ? { name: "" } : parseAction(action);
    // ペーンへ戻す pane.focus はアプリ側で後から効き、続けて入るモードが取ったキーボードを奪い返すため、
    // モードに入るときは戻さない
    if (MODES.has(name)) {
      this.mode = "NORMAL";
      this.leaderTimer?.cancel();
    } else {
      this.leave();
    }
    if (action == null) return;
    if (name.startsWith(SELF)) {
      this.command(name.slice(SELF.length), cx, args);
    } else {
      run(name, args);
    }
  }

  key(e, cx) {
    if (this.mode === "LEADER") {
      this.leaderKey(e, cx);
    } else if (this.mode === "JUMP" || this.mode === "SWAP") {
      this.jumpKey(e);
    } else if (this.mode === "COPY") {
      if (!this.copyKey(e, cx)) return;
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
      else if (this.hadFocus) {
        this.mode = "NORMAL";
        this.copy = null;
        // 描画中に shared を書き換えると、それを見ている mod の描画とぶつかるため後で消す
        if (shared("jump")) Promise.resolve().then(() => setShared("jump", null));
      }
    }
    const t = theme();
    const mode = this.copy?.visual ? "VISUAL" : this.mode;
    return h_flex()
      .id("wez-status")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_window_mouse_up("left", () => snapSidebar())
      .size_full()
      .justify_end()
      // UI フォントは数字の幅がそろわず、時計が秒ごとに伸び縮みする
      .font_family(settings().font_family ?? "JetBrains Mono")
      .text_size(12)
      .items_center()
      // モード名の長さ (4〜6 文字) で時計が左右に動かないよう、モードの場所の幅を固定する
      .child(h_flex().w(76).h_full().flex_none().items_center().justify_end()
        .child(this.mode === "NORMAL"
          ? div().px(10).text_color(t.dim).child(mode)
          : div().h(22).px(10).flex().items_center().rounded(999).bg(t.accent).text_color(t.accent_foreground).font_semibold().child(mode)))
      .child(div().px(10).text_color(t.dim).child(clock()));
  }
}
