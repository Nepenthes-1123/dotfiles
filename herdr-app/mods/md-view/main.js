// Markdown を右のペーンに整形して出す。LEADER m で、今のペーンのフォルダと、そのマシンの
// Obsidian の vault の .md を一覧にして選ぶ。今のペーンの nvim で開いている .md (今のバッファ、ほかのバッファの順) は先頭に出す。props に file があればペーン、無ければ
// (mod.open で開いた) 一覧として描く。
// ペーンは保存されるたびに読み直し、相対リンクの .md と [[ノート名]] は同じペーンで辿り、
// http はブラウザで開く。

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { exec, hc, readTextFile, focused, panes, spaces, run, notify, props, closeOverlay, theme, window, settings } from "herdr";

const VISIBLE = 14;
const ROW = 28;

// 選んでいる行の花びら (DESIGN.md の選択の印)。Nerd Font の字形で UI のフォントには無いので端末のフォントで描き、
// 行の作りを変えないよう左の余白に重ねる
const petal = (t) => div().absolute().left(3).top(0).bottom(0).flex().items_center()
  .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent).child("\u{f1885}"));
// 保存を拾う間隔。watchFolder は手元のマシンしか見られず、WSL のファイルを読むので読み比べる
const POLL = 1000;

const basename = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const dirname = (p) => p.replace(/[\\/][^\\/]*$/, "");
const stem = (p) => basename(p).replace(/\.md$/i, "").toLowerCase();

// Windows の C:\ も / で揃える (readTextFile はどちらも読める)
function join(dir, rel) {
  const abs = rel.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rel);
  const out = [];
  for (const part of (abs ? rel : `${dir}/${rel}`).split(/[\\/]/)) {
    if (part === "..") out.pop();
    else if (part !== "." && (part || !out.length)) out.push(part);
  }
  return out.join("/");
}

async function lines(command, args, options, separator) {
  const r = await exec(command, args, options);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${command} exited ${r.code}`);
  return r.stdout.split(separator).filter(Boolean);
}

// git の中は ls-files (無視したものを除く)、外 (と作業ツリーの無い bare ルート) は find で浅く探す。
// 手元の Windows では find が別物 (find.exe) なので、git の外は探さない
async function listMd(cwd, on) {
  try {
    return await lines("git", ["ls-files", "-z", "-co", "--exclude-standard", "--", "*.md"], { cwd, on }, "\0");
  } catch (error) {
    if (!on && window()?.platform === "windows") throw error;
    const found = await lines("find", [".", "-maxdepth", "3", "-name", "*.md", "-not", "-path", "*/node_modules/*", "-not", "-path", "*/.git/*"], { cwd, on }, "\n");
    return found.map((f) => f.replace(/^\.\//, ""));
  }
}

// vault の場所は nvim の obsidian.nvim と同じく OBSIDIAN_VAULT_PATH、無ければ ~/Documents/slip-box。
// exec はシェルの設定を読まないので、ログインシェル (Windows は PowerShell) から読む。フォルダが無ければ空
const VAULT_SH = 'v="${OBSIDIAN_VAULT_PATH:-$HOME/Documents/slip-box}"; case "$v" in "~"*) v="$HOME${v#"~"}";; esac; [ -d "$v" ] && printf %s "$v"; exit 0';
const VAULT_PS = "$v = if ($env:OBSIDIAN_VAULT_PATH) { $env:OBSIDIAN_VAULT_PATH } else { Join-Path $HOME 'Documents/slip-box' }; if ($v.StartsWith('~')) { $v = $HOME + $v.Substring(1) }; if (Test-Path -PathType Container $v) { [Console]::Write($v) }";

async function vaultPath(on) {
  const r = on || window()?.platform !== "windows"
    ? await exec("sh", ["-c", 'exec "${SHELL:-sh}" -lc "$1"', "sh", VAULT_SH], { on })
    : await exec("powershell.exe", ["-NoProfile", "-Command", VAULT_PS], { on });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `vault: exited ${r.code}`);
  return r.stdout.trim() || null;
}

// nvim 0.10 からは画面の nvim と本体 (--embed の子) が別プロセスで、ソケットは本体の pid で
// stdpath("run")/nvim.<pid>.<n> にできる。手元の Windows (名前付きパイプ) は見ない
const NVIM_SH = 'for p in "$1" $(pgrep -P "$1"); do for s in "${XDG_RUNTIME_DIR:-/nonexistent}"/nvim."$p".* /tmp/nvim."$USER"/*/nvim."$p".*; do [ -S "$s" ] || continue; nvim --server "$s" --remote-expr "$2"; exit $?; done; done; exit 0';

// 今のバッファを先頭に、ほかのバッファを最近使った順に、1 行 1 つで返す
const NVIM_EXPR = String.raw`join([expand('%:p')] + map(sort(getbufinfo({'buflisted': 1}), {a, b -> b.lastused - a.lastused}), {_, b -> b.name}), "\n")`;
const MD = /\.(md|markdown)$/i;

// 今のペーンの前面が nvim なら、開いている .md の絶対パス (今のバッファが先頭)。それ以外は空
async function nvimFiles(on) {
  const terminal = panes().find((p) => p.focused)?.terminal;
  if (!terminal || (!on && window()?.platform === "windows")) return [];
  const r = await hc(["get", terminal, "--json"]);
  if (r.code !== 0) throw new Error(`hc get ${terminal}: ${r.stderr.trim()}`);
  const fg = JSON.parse(r.stdout).foreground;
  if (fg?.name !== "nvim" || !fg.pid) return [];
  // PATH (mise の nvim) はログインシェルから借り、グロブが空でも止まらないよう本体は sh で動かす
  const q = await exec("sh", ["-c", 'exec "${SHELL:-sh}" -lc \'exec sh -c "$1" sh "$2" "$3"\' sh "$@"', "sh", NVIM_SH, String(fg.pid), NVIM_EXPR], { on });
  if (q.code !== 0) throw new Error(`nvim に開いているファイルを聞けない: ${(q.stderr || q.stdout).trim()}`);
  const [current, ...rest] = q.stdout.split("\n").map((path) => path.trim());
  return [current, ...rest].filter((path) => MD.test(path)).map((path) => ({ path: join("", path), current: path === current }));
}

// vault の無いマシンでは null
async function vaultFiles(on) {
  const path = await vaultPath(on);
  if (!path) return null;
  const top = await exec("git", ["-C", path, "rev-parse", "--show-toplevel"], { on });
  const root = join("", top.code === 0 ? top.stdout.trim() : path);
  return { root, files: await listMd(root, on) };
}

// GitHub の alert と Obsidian の callout (`> [!NOTE] 見出し`) の印。別名は Obsidian に合わせる
const CALLOUT = [
  ["\u2139\ufe0f", "note info"],
  ["\ud83d\udca1", "tip hint"],
  ["\u2757", "important"],
  ["\u26a0\ufe0f", "warning attention caution"],
  ["\ud83d\uded1", "danger error"],
  ["\u2611\ufe0f", "todo"],
  ["\ud83d\udccb", "abstract summary tldr"],
  ["\u2705", "success check done"],
  ["\u2753", "question help faq"],
  ["\u274c", "failure fail missing"],
  ["\ud83d\udc1e", "bug"],
  ["\ud83d\udcdd", "example"],
  ["\ud83d\udcac", "quote cite"],
];
const calloutIcon = (type) => CALLOUT.find(([, names]) => names.split(" ").includes(type))?.[0] ?? "\ud83d\udccc";

// Obsidian の書き方のうち TextView が知らないものを、普通の Markdown に直す。コードの中は変えない
function prepare(text) {
  let head = "";
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (front) {
    head = "```yaml\n" + front[1] + "\n```\n\n";
    text = text.slice(front[0].length);
  }
  const wiki = /!?\[\[([^\]|#]*)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;
  return head + text.split(/(^```[\s\S]*?^```)/m)
    .map((part, i) => (i % 2 ? part : part
      .replace(wiki, (_m, target, heading, alias) =>
        `[${alias || target + (heading ?? "")}](wiki:${encodeURIComponent(target.trim())})`)
      // 印と見出しを太字の 1 行にする。折りたたみの +/- は無視して常に開いて出す
      .replace(/^((?:>\s?)+)\[!([A-Za-z-]+)\][+-]?[ \t]*(.*)$/gm, (_m, quote, type, title) => {
        const name = type.toLowerCase();
        return `${quote}**${calloutIcon(name)} ${title.trim() || name[0].toUpperCase() + name.slice(1)}**`;
      })))
    .join("");
}

export default class MdView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.file) this.initPane(p, cx);
    else this.initPick(cx);
  }

  // ---- ペーン

  initPane(p, cx) {
    this.file = p.file;
    this.on = p.machine ?? null;
    this.text = null;
    this.error = null;
    this.back = [];
    this.forward = [];
    this.load(cx);
    // active (前面にあるか) ではなく visible で見る。Windows 側のエディタで書きながら横で読むと、herdr-app は前面に無い
    cx.timer.every(POLL, (cx) => { if (window()?.visible) this.load(cx); });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    const file = this.file;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(file, { on: this.on });
        if (file !== this.file) return;
        const error = text === null ? `見つからない: ${file}` : null;
        if (text !== this.text || error !== this.error) {
          this.text = text;
          this.error = error;
          cx.notify();
        }
      } catch (e) {
        if (file === this.file) {
          this.error = String(e);
          cx.notify();
        }
      } finally {
        this.loading = false;
      }
    });
  }

  go(file, cx) {
    this.back.push(this.file);
    this.forward = [];
    this.show(file, cx);
  }

  history(step, cx) {
    const [from, to] = step < 0 ? [this.back, this.forward] : [this.forward, this.back];
    const file = from.pop();
    if (!file) return;
    to.push(this.file);
    this.show(file, cx);
  }

  show(file, cx) {
    this.file = file;
    this.text = null;
    this.error = null;
    this.loading = false;
    this.load(cx);
    cx.notify();
  }

  follow(url, cx) {
    if (/^https?:\/\//i.test(url)) return cx.open_url(url);
    cx.spawn(async (cx) => {
      let path;
      if (url.startsWith("wiki:")) path = await this.wiki(decodeURIComponent(url.slice(5)));
      else {
        const raw = decodeURIComponent(url.replace(/^file:\/\//, "").replace(/#.*$/, ""));
        if (!raw) return; // 同じノートの見出しへのリンク
        path = join(dirname(this.file), raw);
      }
      if (!path) return notify({ title: "ノートが見つからない", body: url, level: "warning" });
      if (!/\.md$/i.test(path)) return notify({ title: "Markdown 以外は開かない", body: path, level: "info" });
      this.go(path, cx);
    });
  }

  // Obsidian と同じく vault 全体から名前で探す。vault の外のノートは、同じフォルダの <名前>.md とみなす
  async wiki(target) {
    this.vault ??= await vaultFiles(this.on).catch(() => null);
    const v = this.vault;
    if (v && this.file.startsWith(`${v.root}/`)) {
      const want = target.replace(/\.md$/i, "").toLowerCase();
      const hit = v.files.find((f) => f.replace(/\.md$/i, "").toLowerCase() === want)
        ?? v.files.find((f) => stem(f) === stem(want));
      return hit ? join(v.root, hit) : null;
    }
    return join(dirname(this.file), /\.md$/i.test(target) ? target : `${target}.md`);
  }

  renderPane() {
    const t = theme();
    const button = (id, label, enabled, step) => div()
      .id(id)
      .size(26)
      .flex()
      .items_center()
      .justify_center()
      .rounded(8)
      .text_color(enabled ? t.foreground : t.dim)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.accent)).on_click((_e, cx) => this.history(step, cx)))
      .child(label);
    return v_flex()
      .id("md-view")
      .size_full()
      .bg(t.background)
      .child(
        h_flex().h(30).flex_none().px(8).gap(6).items_center().border_b_1().border_color(t.border).text_size(12)
          .child(button("md-back", "\u2039", this.back.length > 0, -1))
          .child(button("md-forward", "\u203a", this.forward.length > 0, 1))
          .child(div().flex_none().font_semibold().text_color(t.foreground).child(basename(this.file)))
          .child(div().min_w(0).truncate().text_color(t.dim).child(dirname(this.file))),
      )
      .child(
        div().flex_1().min_h(0).px(18).py(12).text_size(13).text_color(t.foreground)
          .when(Boolean(this.error), (el) => el.child(div().text_color(t.ansi1).child(this.error)))
          .when(!this.error && this.text === null, (el) => el.child(div().text_color(t.dim).child("Loading…")))
          .when(!this.error && this.text !== null, (el) => el.child(
            TextView.markdown(`md-${this.file}`, prepare(this.text ?? ""))
              .size_full()
              .selectable(true)
              .scrollable(true)
              .on_link_click((url, cx) => this.follow(url, cx)),
          )),
      );
  }

  // ---- 一覧

  initPick(cx) {
    this.entries = null;
    this.error = null;
    this.filter = "";
    this.at = 0;
    const f = focused();
    this.on = spaces().find((s) => s.id === f?.space)?.machine ?? null;
    const cwd = f?.cwd ?? null;
    this.input = InputState.new({ placeholder: "Markdown を探す (このフォルダと vault)" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.open(this.rows()[this.at]));
    this.input.focus();
    cx.spawn(async (cx) => {
      const [nvim, here, vault] = await Promise.allSettled([nvimFiles(this.on), cwd ? listMd(cwd, this.on) : Promise.resolve([]), vaultFiles(this.on)]);
      const entries = [];
      const seen = new Set();
      const add = (path, label, kind) => {
        if (seen.has(path)) return;
        seen.add(path);
        entries.push({ path, label, kind });
      };
      if (nvim.status === "fulfilled") for (const { path, current } of nvim.value) {
        const base = [cwd && join("", cwd), vault.value?.root].find((d) => d && path.startsWith(`${d}/`));
        add(path, base ? path.slice(base.length + 1) : path, current ? "nvim" : "nvim buf");
      }
      if (here.status === "fulfilled") for (const rel of here.value) add(join(cwd, rel), rel, "here");
      if (vault.status === "fulfilled" && vault.value) for (const rel of vault.value.files) add(join(vault.value.root, rel), rel, "vault");
      const failed = [nvim, here, vault].filter((r) => r.status === "rejected").map((r) => String(r.reason));
      this.error = failed.length ? failed.join(" / ") : null;
      this.entries = entries;
      cx.notify();
    });
  }

  rows() {
    const words = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    return (this.entries ?? []).filter((e) => words.every((w) => e.label.toLowerCase().includes(w)));
  }

  open(e) {
    if (!e) return;
    closeOverlay(props().overlay);
    run("pane.split", { direction: "right", mod: "md-view", props: { file: e.path, machine: this.on } });
  }

  renderPick() {
    const t = theme();
    const rows = this.rows();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    let start = Math.min(this.start ?? 0, Math.max(0, rows.length - VISIBLE));
    if (this.at < start) start = this.at;
    if (this.at >= start + VISIBLE) start = this.at - VISIBLE + 1;
    this.start = start;
    const shown = rows.slice(start, start + VISIBLE);
    const row = (e, i) => h_flex()
      .id(`md-${e.path}`)
      .relative()
      .mx(4)
      .pl(16)
      .pr(10)
      .h(ROW)
      .flex_none()
      .gap(8)
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .when(start + i === this.at, (el) => el.bg(t.selected).child(petal(t)))
      .when(start + i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => this.open(e))
      .child(div().flex_none().text_color(t.foreground).child(basename(e.label)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(dirname(e.label) === e.label ? "" : dirname(e.label)))
      .child(div().flex_none().text_size(11).text_color({ vault: t.ansi5, nvim: t.ansi2, "nvim buf": t.ansi2 }[e.kind] ?? t.dim).child(e.kind));
    return v_flex()
      .id("md-pick")
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        const control = e.modifiers.control;
        if (k === "escape") return closeOverlay(props().overlay);
        if (rows.length && (k === "down" || (control && k === "n"))) this.at = (this.at + 1) % rows.length;
        else if (rows.length && (k === "up" || (control && k === "p"))) this.at = (this.at + rows.length - 1) % rows.length;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Markdown"))
      .child(
        h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent)
          .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)),
      )
      .when(Boolean(this.error), (el) => el.child(div().text_size(11).text_color(t.ansi1).child(this.error)))
      .child(
        v_flex()
          .h(Math.max(1, shown.length) * ROW)
          .flex_none()
          .children(shown.map(row))
          .when(this.entries === null, (el) => el.child(div().px(14).py(8).text_color(t.dim).child("Looking…")))
          .when(this.entries !== null && rows.length === 0, (el) => el.child(div().px(14).py(8).text_color(t.dim).child("No Markdown files."))),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child(`↑↓/ctrl+n/p move · ↵ open beside · esc close · ${rows.length}`));
  }

  render() {
    return this.file ? this.renderPane() : this.renderPick();
  }
}
