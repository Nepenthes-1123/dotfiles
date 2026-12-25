// 端末で Ctrl+クリックした画像と CSV・TSV を、右のペーンに出す (link.js が開く)。
// 画像は合わせた大きさで出し、クリックで原寸 (はみ出した分はスクロール) と切り替える。
// CSV・TSV は表にし、数字の列は右に寄せる。どちらも書き換えられたら読み直す。

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { exec, appHome, props, theme, window, settings, checking, readTextFile, writeTextFile } from "herdr";

// 書き換えを拾う間隔。watchFolder は手元のマシンしか見られず、WSL のファイルを見るので stat を読み比べる
const POLL = 1500;
// image() は app のフォルダの中しか読めないので、画像はここへ写してから出す
const CACHE = "mods/file-view/.cache";
const TABLE_LIMIT = 4 * 1024 * 1024;
const ROW = 26;
const CELL_PAD = 10;
const CELL_MAX = 360;

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const basename = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const dirname = (p) => p.replace(/[\\/][^\\/]*$/, "");
const ext = (p) => (/\.([^./\\]+)$/.exec(p)?.[1] ?? "").toLowerCase();

async function run(args, on) {
  const r = await exec("sh", ["-c", ...args], { on });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `exited ${r.code}`);
  return r.stdout;
}

// Windows の app のフォルダを、exec が動くマシン (WSL) のパスにする
const CACHE_DIR = 'd="$1"; command -v wslpath >/dev/null 2>&1 && d=$(wslpath -u "$1"); mkdir -p "$d" && printf %s "$d"';
const STAT = 'stat -c "%Y %s" -- "$1"';
// 古い写しは、閉じ損ねたペーン (アプリの強制終了など) の分も含めて 1 日で消す
const SWEEP = 'find "$1" -maxdepth 1 -type f -mmin +1440 -delete';
const COPY = 'cp -- "$1" "$2/$3" && file -b -- "$1"';

// RFC 4180 の引用 ("" は " 1 つ) を読む。引用の中の改行も値に含める
function parse(text, sep) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// file は JPEG の「density 1x1」なども出すので、最後の「幅x高さ」を大きさとみなす
function rasterSize(info) {
  const m = [...info.matchAll(/(\d+) ?x ?(\d+)/g)].pop();
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

// file は SVG の大きさを出さないので、ルートの width・height、無ければ viewBox から読む
function svgSize(text) {
  const root = /<svg\b[^>]*>/i.exec(text ?? "")?.[0] ?? "";
  const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  const px = (v) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : null);
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const width = px(attr("width")) ?? box?.[2];
  const height = px(attr("height")) ?? box?.[3];
  return width > 0 && height > 0 ? { width, height } : null;
}

// herdr-app は SVG を書かれた大きさで絵にしてから引き伸ばすので、24px のアイコンは広げるとぼやける。
// 写しの width・height を長い辺 2048px まで広げ、細かく描かせる (viewBox が無いと中身が広がらないので足す)
const RASTER = 2048;
function enlarge(text, size) {
  if (!size) return text;
  const k = Math.max(1, RASTER / Math.max(size.width, size.height));
  return text.replace(/<svg\b[^>]*>/i, (tag) => {
    let out = tag.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/\sviewBox\s*=/i.test(out)) out = out.replace(/^<svg/i, `<svg viewBox="0 0 ${size.width} ${size.height}"`);
    return out.replace(/^<svg/i, `<svg width="${size.width * k}" height="${size.height * k}"`);
  });
}

const NUMBER = /^[-+]?[\d,]*\.?\d+(?:[eE][-+]?\d+)?%?$/;

function table(text, sep) {
  const [head = [], ...body] = parse(text.replace(/^\ufeff/, ""), sep);
  const columns = Math.max(head.length, ...body.map((r) => r.length));
  const numeric = Array.from({ length: columns }, (_, c) => {
    const values = body.map((r) => (r[c] ?? "").trim()).filter(Boolean);
    return values.length > 0 && values.every((v) => NUMBER.test(v));
  });
  // 文字幅は測れないので、全角を 2 つ分に数えた文字数から決める
  const width = (s) => [...s].reduce((n, ch) => n + (ch.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
  const widths = Array.from({ length: columns }, (_, c) => {
    const longest = Math.max(width(head[c] ?? ""), ...body.slice(0, 500).map((r) => width((r[c] ?? "").split("\n")[0])));
    return Math.min(CELL_MAX, Math.max(48, longest * 7.4 + CELL_PAD * 2));
  });
  return { head, body, columns, numeric, widths };
}

export default class FileView extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.file = p.file;
    this.on = p.machine ?? null;
    this.kind = IMAGE.test(this.file ?? "") ? "image" : "table";
    this.stamp = null;
    this.error = null;
    this.size = { width: 0, height: 0 };
    this.actual = false;
    this.id = Math.random().toString(36).slice(2, 10);
    this.serial = 0;
    if (!this.file || checking()) return;
    this.load(cx);
    // active ではなく visible で見る。横のエディタで書き換えながら見ても、herdr-app は前面に無い
    cx.timer.every(POLL, (cx) => { if (window()?.visible) this.load(cx); });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const stamp = (await run([STAT, "sh", this.file], this.on)).trim();
        if (stamp === this.stamp) return;
        this.stamp = stamp;
        this.bytes = Number(stamp.split(" ")[1]);
        if (this.kind === "image") await this.copy();
        else await this.read();
        this.error = null;
      } catch (e) {
        this.error = String(e.message ?? e);
        this.stamp = null;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // 同じ名前に上書きすると古い絵が残ることがあるので、書き換えのたびに名前を変えて前の写しを消す
  async copy() {
    this.dir ??= await run([CACHE_DIR, "sh", `${appHome()}/${CACHE}`], null);
    if (this.serial === 0) await run([SWEEP, "sh", this.dir], null);
    const name = `${this.id}-${++this.serial}.${ext(this.file)}`;
    if (ext(this.file) === "svg") {
      const text = await readTextFile(this.file, { on: this.on });
      if (text === null) throw new Error(`見つからない: ${this.file}`);
      this.natural = svgSize(text);
      await writeTextFile(`${appHome()}/${CACHE}/${name}`, enlarge(text, this.natural), null);
    } else {
      this.natural = rasterSize(await run([COPY, "sh", this.file, this.dir, name], null));
    }
    const old = this.image;
    this.image = name;
    if (old) await run(['rm -f -- "$1/$2"', "sh", this.dir, old], null);
  }

  async read() {
    const sep = ext(this.file) === "tsv" ? "\t" : ",";
    const text = await run(['head -c "$2" -- "$1"', "sh", this.file, String(TABLE_LIMIT)], this.on);
    this.truncated = this.bytes > TABLE_LIMIT;
    // 途中で切ったときは、切れた最後の行を捨てる
    this.table = table(this.truncated ? text.slice(0, text.lastIndexOf("\n") + 1) : text, sep);
  }

  async close() {
    if (this.dir && this.image) await exec("rm", ["-f", "--", `${this.dir}/${this.image}`]);
  }

  header(t) {
    const info = this.kind === "image"
      ? (this.natural ? `${this.natural.width} × ${this.natural.height}` : "")
      : (this.table ? `${this.table.body.length} 行 × ${this.table.columns} 列${this.truncated ? " (先頭 4 MiB)" : ""}` : "");
    return h_flex().h(30).flex_none().px(12).gap(6).items_center().border_b_1().border_color(t.border).text_size(12)
      .child(div().flex_none().font_semibold().text_color(t.foreground).child(basename(this.file)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(dirname(this.file)))
      .when(Boolean(info), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(info)))
      .when(this.kind === "image" && Boolean(this.natural), (el) => el.child(
        div().id("fv-zoom").flex_none().h(22).px(8).flex().items_center().rounded(8).text_size(11).cursor_pointer()
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.accent))
          .on_click((_e, cx) => { this.actual = !this.actual; cx.notify(); })
          .child(this.actual ? "100%" : "Fit"),
      ));
  }

  renderImage(t) {
    if (!this.image) return div();
    const src = `${CACHE}/${this.image}`;
    if (this.actual && this.natural) {
      return div().id("fv-scroll").size_full().overflow_scroll()
        .child(image(src).w(this.natural.width).h(this.natural.height));
    }
    // 画素の絵は原寸より大きくしない (小さなアイコンがぼやけて大きく出ないように)。SVG は崩れないので広げる
    const fit = this.natural
      ? Math.min(ext(this.file) === "svg" ? Infinity : 1, (this.size.width - 32) / this.natural.width, (this.size.height - 62) / this.natural.height)
      : null;
    return div().size_full().flex().items_center().justify_center()
      .child(fit && fit > 0
        ? image(src).w(this.natural.width * fit).h(this.natural.height * fit)
        : image(src).size_full());
  }

  renderTable(t) {
    const tb = this.table;
    if (!tb) return div();
    const mono = settings().font_family ?? "JetBrains Mono";
    const gutter = Math.max(36, String(tb.body.length).length * 8 + CELL_PAD * 2);
    const total = gutter + tb.widths.reduce((a, b) => a + b, 0);
    const cell = (text, c, strong) => div()
      .w(tb.widths[c]).flex_none().px(CELL_PAD).truncate()
      .when(tb.numeric[c], (el) => el.text_right().font_family(mono))
      .text_color(t.foreground)
      .when(strong, (el) => el.font_semibold())
      .child((text ?? "").split("\n")[0]);
    const line = (cells, i, strong) => h_flex().h(ROW).w(total).items_center()
      .child(div().w(gutter).flex_none().px(CELL_PAD).text_right().text_size(11).text_color(t.dim).font_family(mono).child(strong ? "" : String(i + 1)))
      .children(Array.from({ length: tb.columns }, (_, c) => cell(cells[c], c, strong)));
    // 見出しを残したまま縦に送れるよう、横のスクロールの中に見出しと縦の仮想リストを重ねる。
    // 仮想リストは高さが決まっていないと描かれないので、ペーンの高さから引いて渡す
    const height = Math.max(ROW, this.size.height - 30 - ROW - 8);
    return div().id("fv-x").size_full().overflow_x_scroll().text_size(12)
      .child(v_flex().w(total)
        .child(line(tb.head, 0, true).bg(t.hover).border_b_1().border_color(t.border))
        .child(div().relative().h(height)
          .child(v_virtual_list("fv-rows", tb.body.length, ROW, (i) => String(i),
            (range) => tb.body.slice(range.start, range.end).map((r, k) => {
              const i = range.start + k;
              return line(r, i, false).id(`fv-r${i}`).hover((s) => s.bg(t.hover));
            })))
          .child(Scrollbar.vertical("fv-rows").absolute().inset_0())));
  }

  render() {
    const t = theme();
    if (!this.file) return div().size_full().bg(t.background);
    return v_flex()
      .id("file-view")
      .size_full()
      .bg(t.background)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .child(this.header(t))
      .child(
        div().flex_1().min_h(0).text_size(13)
          .when(Boolean(this.error), (el) => el.child(div().p(18).text_color(t.ansi1).child(this.error)))
          .when(!this.error && this.stamp === null, (el) => el.child(div().p(18).text_color(t.dim).child("Loading…")))
          .when(!this.error && this.stamp !== null, (el) => el.child(this.kind === "image" ? this.renderImage(t) : this.renderTable(t))),
      );
  }
}
