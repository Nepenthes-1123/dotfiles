// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.
//
// herdr-app 0.1.18 の同梱 spaces mod (Apache-2.0) を `mod.clone` で複製し、gwt-init の構成
// (<project>/.git が実体の bare リポジトリで、worktree は <project>/<ブランチ名>) に合わせたもの。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - bare ルートのスペースを親として扱い、その worktree のスペースを下にツリーで並べる
//   - 名前を付けていない worktree のスペースに「リポジトリ/ブランチ」、bare ルートのスペースに「リポジトリ」の名前を付ける。
//     cd で移ると付け直し、どちらでもない場所では herdr の自動の名前に戻す
//   - ツリーの中では、親と重なる「リポジトリ/」を省いて表示する。bare ルートの行にはリポジトリ名を添えない
//   - 親の行の右端のボタンで、リポジトリごとに worktree を畳める (選択中のスペースは畳んでも出す)
//   - LEADER f のラベルジャンプのラベルを、行・マシンの見出し・新しいスペースのボタンに描く
//   - `gwt-spaces.fold:<マシン名>` (この端末は空) でマシンを開閉する (LEADER f から使う)
//   - ブランチの GitHub の PR (番号と状態) と CI の結果を、行の右に出す。クリックでブラウザに開く
//   - 行の 📌 ボタンでスペースをピンし、一番上の「Pinned」にまとめる (agents のピンと同じ)。bare ルートを
//     ピンすると、その worktree もツリーのまま一緒に上へ移る
//   - ボタンに触れたときの文字色を foreground から accent にする (DESIGN.md の「反応と動き」)
//   - 選んでいる行の頭に、Nerd Font の花びらの印を出す (DESIGN.md)
//   - 入りきらない名前を「…」で切らず、見えている末尾をだんだん薄くして消す (DESIGN.md の「形」)
//   - スペースの頭文字を、同梱版の鮮やかな色の表ではなく端末の色で淡く塗り、文字を暗くする (DESIGN.md)
//   - 文字の大きさを DESIGN.md の 11・12・13・15 にそろえる
//   - 行の高さと角丸を DESIGN.md (1 行は 28、2 行は 44、見出しは 30、角丸 8) にそろえる
//   - アイコンのボタンを DESIGN.md (26 の正方形・角丸 8、触れると文字が accent) にそろえる
//   - 小さなバッジと状態の印を DESIGN.md (バッジはピル形、印は丸 7・線の丸・明滅する丸) にそろえる
//   - 行の背景 (hover・selected) を、色の層の opacity の transition でゆっくり変える (DESIGN.md の「反応と動き」)
//   - マシンの見出しが出ていないとき (リモートのマシンが無いとき) は、畳んだ状態があっても 60 秒ごとの見直しを止めない
//   - 一覧の大きさが変わったときだけ、選んでいる行が見えるようにスクロールする (同梱版は大きさの知らせのたびに戻す)
//   - 折り畳みやピンのボタンが出る行では、名前とブランチ・PR の欄を縮めてボタンを行の中に収める
//   - 一覧のスクロールバーを、いつも出すのではなくマウスが乗ったときだけ出す
//   - 右クリックのメニューを wez-menu (閉じるときに undo-close を通す複製) にする
//   - ピンを外したスペースを、ピンを付ける前の場所 (後ろにあったスペースの前) に戻す
//   - 細いレールで、作業中などの印を番号に重ねず、番号の右に場所を取って出す
//   - 一覧の外で放したドラッグを、次にポインタが行に乗ったときに終わらせる (薄い行と線が残らないようにする)

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, nextCommand, settings } from "herdr";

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

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const RAIL_CELL = 32;
const PETAL = "\u{f1885}";
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
// 折り畳みやピンのボタンが出る行では守らない。サイドバーは 160px が最小で、守るとボタンが右へ押し出されて押せない
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// gh を呼ぶ間隔の下限。リポジトリの中でコマンドやエージェントの番が終わるたび (と FALLBACK ごと) に
// 見直すが、GitHub の API の回数を使い切らないよう、これより短い間隔では呼ばない
const GH_MIN = 30000;
// gh は mise などで入れていると、ログインシェルを通さないと PATH に無い (exec はシェルの設定を読まない)
function gh(args, cwd, on) {
  if (!on) return exec("gh", args, { cwd });
  return exec("sh", ["-c", 'exec "${SHELL:-sh}" -lc \'exec gh "$@"\' gh "$@"', "sh", ...args], { cwd, on });
}
// GitHub のリモートが無いリポジトリは、印を出さないだけで誤りではない
const NOT_GITHUB = /no git remotes|none of the git remotes|not a git repository|known GitHub host/i;
// PR のチェック (CheckRun・StatusContext) や Actions の実行をまとめた結果。1 つでも落ちていれば failure
function ciState(items) {
  let pending = false;
  for (const c of items ?? []) {
    const result = (c.conclusion || c.state || "").toUpperCase();
    if ((c.status && c.status.toUpperCase() !== "COMPLETED") || result === "PENDING" || result === "EXPECTED") pending = true;
    else if (!["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result)) return "failure";
  }
  return pending ? "pending" : items?.length ? "success" : null;
}
const PR_COLOR = { open: "ansi2", draft: "dim", merged: "ansi5", closed: "ansi1" };
const PR_RANK = { open: 0, draft: 1, merged: 2, closed: 3 };
const prBefore = (a, b) => (PR_RANK[a.state] ?? 4) - (PR_RANK[b.state] ?? 4) || b.pr - a.pr;
const CI_MARK = { success: ["\u2713", "ansi2"], failure: ["\u2717", "ansi1"], pending: ["\u25cf", "ansi3"] };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
function stateMark(t, status, key) {
  if (status === "working") return div().size(7).rounded(999).bg(t.working).loop("opacity", breath(key));
  if (status === "idle") return div().size(7).rounded(999).border(1.5).border_color(t.idle);
  if (status === "blocked" || status === "done") return div().size(7).rounded(999).bg(t[status]);
  return null;
}

function pinFirst(rows, pins) {
  const groups = [];
  for (const r of rows) (r.tree && groups.length ? groups.at(-1).push(r) : groups.push([r]));
  const top = [], rest = [];
  for (const group of groups) {
    if (pins.has(group[0].w.id)) {
      top.push(...group.map((r) => ({ ...r, pinned: true })));
      continue;
    }
    const kids = group.slice(1);
    top.push(...kids.filter((k) => pins.has(k.w.id)).map((k) => ({ ...k, tree: null, pinned: true })));
    const left = kids.filter((k) => !pins.has(k.w.id));
    rest.push({ ...group[0], kids: group[0].kids ? left.length : 0 }, ...left.map((k, n) => ({ ...k, tree: n === left.length - 1 ? "└─" : "├─" })));
  }
  return [...top, ...rest];
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked, bare }, null: not a repo
    this.gh = {}; // repo -> { branches: { <ブランチ>: { pr, state, ci, url } } } または { error }
    this.ghAt = {}; // repo -> gh を最後に呼んだとき
    // スペース -> この mod が付けた名前。今の名前がこれと同じ間は、人が付け直していないとみなして付け直す
    try { this.given = JSON.parse(localStorage.getItem("spaces.given") ?? "{}") ?? {}; } catch { this.given = {}; }
    this.asked = {}; // スペース -> 頼んだがまだ反映されていない名前 ("" は自動の名前に戻す)
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.listSize = null; // 一覧の前の大きさ。変わったときだけ選んでいる行へ戻す
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    try { this.reposFolded = new Set(JSON.parse(localStorage.getItem("repos.folded") ?? "[]")); } catch { this.reposFolded = new Set(); }
    // スペース -> ピンを付けたとき後ろにあったスペース (null は一番下)。ピンを外すとその前に戻す
    try { this.pinFrom = JSON.parse(localStorage.getItem("spaces.pinFrom") ?? "{}") ?? {}; } catch { this.pinFrom = {}; }
    this.rows = [];
    cx.spawn(async (cx) => {
      for (;;) {
        const command = String(await nextCommand());
        const at = command.indexOf(":");
        if (at < 0 || command.slice(0, at) !== "fold") continue;
        this.toggleMachine(command.slice(at + 1) || null);
        cx.notify();
      }
    });
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    this.refreshGh(due, now, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      // マシンの見出しはリモートのマシンがあるときだけ描くので、無いときは畳んだ状態が画面に表れない。
      // 以前畳んだ状態が残っていても、見えないまま見直しを止めないようにする
      const grouped = sp.some((s) => s.machine) || this.machines.length > 0 || Object.keys(this.reconnecting).length > 0;
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        const hidden = grouped && this.folded.has(JSON.parse(k)[0]);
        if (asks && !hidden && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      // bare ルートには作業ツリーが無く --show-toplevel が失敗するので、親になれるかは別に聞く
      if (r.code !== 0 && common.code === 0) {
        const repo = common.stdout.replace(/\n$/, "");
        const bare = await exec("git", ["--git-dir", repo, "rev-parse", "--is-bare-repository"], { cwd, on });
        if (repo.endsWith("/.git") && bare.code === 0 && bare.stdout.trim() === "true") {
          this.git[key] = { name: repoName(repo), branch: null, ahead: 0, behind: 0, repo: JSON.stringify([on, repo]), linked: false, bare: true };
          if (!on) this.watch(repo, cx);
          return;
        }
      }
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  // git を見直したリポジトリと、まだ一度も見ていないリポジトリの PR と CI を見直す
  refreshGh(due, now, cx) {
    const repos = new Map();
    for (const [k, g] of Object.entries(this.git)) {
      if (!g?.repo || repos.has(g.repo)) continue;
      if ((due.has(k) || !(g.repo in this.ghAt)) && now - (this.ghAt[g.repo] ?? 0) > GH_MIN) repos.set(g.repo, JSON.parse(k)[1]);
    }
    for (const [repo, cwd] of repos) {
      this.ghAt[repo] = now;
      cx.spawn(async (cx) => {
        await this.checkGh(repo, cwd);
        cx.notify();
      });
    }
  }

  async checkGh(repo, cwd) {
    const on = JSON.parse(repo)[0];
    let prs, runs;
    try {
      [prs, runs] = await both(
        gh(["pr", "list", "--state", "all", "--limit", "50", "--json", "number,state,isDraft,headRefName,url,statusCheckRollup"], cwd, on),
        gh(["run", "list", "--limit", "50", "--json", "headBranch,headSha,status,conclusion,url"], cwd, on),
      );
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      return;
    }
    const failed = [prs, runs].find((r) => r.code !== 0);
    if (failed) {
      const error = failed.stderr.trim() || `gh exited ${failed.code}`;
      this.gh[repo] = NOT_GITHUB.test(error) ? { branches: {} } : { error };
      return;
    }
    const branches = {};
    // 同じブランチに PR がいくつもあるときは、作り直す前の閉じた PR より今動いている PR を出す
    for (const p of JSON.parse(prs.stdout)) {
      const state = p.state === "OPEN" && p.isDraft ? "draft" : p.state.toLowerCase();
      const pr = { pr: p.number, state, ci: ciState(p.statusCheckRollup), url: p.url };
      const had = branches[p.headRefName];
      if (!had || prBefore(pr, had) < 0) branches[p.headRefName] = pr;
    }
    // PR の無いブランチ (main など) は、最新のコミットで動いた実行をまとめる
    const latest = {};
    for (const r of JSON.parse(runs.stdout)) {
      const l = (latest[r.headBranch] ??= { sha: r.headSha, url: r.url, runs: [] });
      if (l.sha === r.headSha) l.runs.push(r);
    }
    for (const [branch, l] of Object.entries(latest)) branches[branch] ??= { ci: ciState(l.runs), url: l.url };
    this.gh[repo] = { branches };
  }

  ghBadge(g, t) {
    const info = this.gh[g.repo];
    if (!info || g.bare || !g.branch) return null;
    const stop = (el) => el.cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    if (info.error) {
      return stop(div().id(`gh-${g.repo}-${g.branch}`).flex_none().text_color(t.ansi3).child("!"))
        .tooltip(`gh: ${info.error}`)
        .on_click((_e, cx) => cx.stop_propagation());
    }
    const b = info.branches[g.branch];
    if (!b) return null;
    const ci = CI_MARK[b.ci];
    return stop(h_flex().id(`gh-${g.repo}-${g.branch}`).flex_none().gap(3).items_center().rounded(4).px(2))
      .hover((s) => s.bg(t.hover))
      .tooltip([b.pr ? `PR #${b.pr} ${b.state}` : "", b.ci ? `CI ${b.ci}` : ""].filter(Boolean).join(" \u00b7 "))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        cx.open_url(b.url);
      })
      .when(Boolean(b.pr), (el) => el.child(div().text_color(t[PR_COLOR[b.state]] ?? t.dim).child(`#${b.pr}`)))
      .when(Boolean(ci), (el) => el.child(div().text_color(t[ci[1]]).child(ci[0])));
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "wez-menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // フォルダ名 (.main など) のままでは、Agents の一覧や通知でどのリポジトリか分からない。
  // 人が付けた名前は変えない
  nameSpaces(sp, ps, list) {
    const ids = new Set(sp.map((w) => w.id));
    let changed = false;
    for (const id of Object.keys(this.given)) {
      if (this.shown.has(id) && !ids.has(id)) { delete this.given[id]; changed = true; }
    }
    for (const r of list) {
      const id = r.w.id, key = where(r.w, ps);
      if (this.asked[id] !== undefined && (this.asked[id] === "" ? !r.w.named : r.w.name === this.asked[id])) delete this.asked[id];
      if (this.asked[id] !== undefined || !(key in this.git) || this.unsure.has(key)) continue;
      const mine = !r.w.named || r.w.name === this.given[id];
      if (!mine) continue;
      // detached の worktree はブランチが決まるまで今の名前のままにする
      if (r.g?.linked && r.g.branch === "(detached)") continue;
      const name = r.g?.bare ? r.g.name : r.g?.linked ? `${r.g.name}/${r.g.branch}` : "";
      if (name ? r.w.name === name : !r.w.named) continue;
      this.asked[id] = name;
      if (name) this.given[id] = name;
      else delete this.given[id];
      changed = true;
      run("space.rename", { id, name });
    }
    if (changed) localStorage.setItem("spaces.given", JSON.stringify(this.given));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    this.nameSpaces(sp, ps, list);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      if (!r.g || r.g.linked || placed.has(r.g.repo)) {
        out.push({ ...r, tree: null, kids: 0 });
        continue;
      }
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      out.push({ ...r, tree: null, kids: kids.length });
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const sorted = pinFirst(out, new Set(shared("space.pins") ?? []));
    this.rows = sorted;
    const order = sp.map(w => w.id);
    const target = sorted.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < sorted.length; i++) {
        const from = order.indexOf(sorted[i].w.id);
        if (from === i) continue;
        run("space.move", { id: sorted[i].w.id, index: i + 1 });
        moved.add(sorted[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return sorted.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    // 畳むのは一覧の見た目だけ (並び順は ordered() が全部で決める)。細いレールでは開くボタンが無いので畳まない
    const all = this.ordered().filter((r) => collapsed || !r.tree || r.w.active || !this.reposFolded.has(r.g.repo));
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    const pinned = all.filter((r) => r.pinned);
    const rows = all.filter((r) => !r.pinned);
    const top = [
      ...(pinned.length && !collapsed ? [h_flex().id("pinned").px(8).pt(8).h(30).flex_none().items_center().text_size(11).font_medium().text_color(t.dim).child("Pinned")] : []),
      ...pinned.map(draw),
    ];
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    const pinnedAt = pinned.findIndex((r) => r.w.active);
    if (pinnedAt >= 0) this.activeAt = top.length - pinned.length + pinnedAt;
    let before = top.length;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !all.length) return [loadingRow(null)];
      const at = rows.findIndex(r => r.w.active);
      if (at >= 0) this.activeAt = before + at;
      return [...top, ...rows.map(draw)];
    }
    const machineNames = [null, ...remote];
    return [...top, ...machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      // ピンして上に出したスペースしか無いマシンに、空のときの「New space there」は出さない
      const none = !all.some((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      // 新しいスペースのラベルは、空のマシンの「New space there」の行が出ていればそこ、無ければ見出しの + に描く
      const emptyShown = !folded && none && !loading(m) && !(!collapsed && rebuilt);
      const head = h_flex().id(`machine-${m ?? "local"}`).relative().h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(8).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          this.toggleMachine(m);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).px(4).rounded(4).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.bg(t.hover).text_color(t.accent))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).relative().flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.accent))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")
            .children(emptyShown ? [] : jumpBadge(`new:${m ?? ""}`))))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()))
        .children(jumpBadge(`machine:${m ?? ""}`));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).relative().h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(8)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.accent))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(8).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(4).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"))
        .children(jumpBadge(`new:${m ?? ""}`));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.accent))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : none ? [loading(m) ? loadingRow(m) : cell(empty)] : [])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    })];
  }

  // 閉じたスペースの id も消さない。起動直後やマシンにつながる前は spaces() にまだ無く、消すとピンが外れてしまう
  togglePin(w) {
    const pins = shared("space.pins") ?? [];
    if (pins.includes(w.id)) {
      setShared("space.pins", pins.filter((id) => id !== w.id));
      this.unpinTo(w, new Set(pins.filter((id) => id !== w.id)));
      return;
    }
    // worktree の行はピンを外せば親の下へ並べ直されるので、場所を覚えない
    const at = this.rows.findIndex((r) => r.w.id === w.id);
    if (at >= 0 && !this.rows[at].tree) {
      this.pinFrom[w.id] = this.rows.slice(at + 1).find((r) => !r.tree && !r.pinned)?.w.id ?? null;
      localStorage.setItem("spaces.pinFrom", JSON.stringify(this.pinFrom));
    }
    setShared("space.pins", [...pins, w.id]);
  }

  // ピンを付けると実際の並びでも一番上へ動かすので、外したら元の場所へ動かし戻す。
  // 後ろにあったスペースが閉じたかピンされたときは、ピンの直後 (今の場所) に残す
  unpinTo(w, pins) {
    if (!(w.id in this.pinFrom)) return;
    const next = this.pinFrom[w.id];
    delete this.pinFrom[w.id];
    localStorage.setItem("spaces.pinFrom", JSON.stringify(this.pinFrom));
    const sp = spaces();
    const from = sp.findIndex((s) => s.id === w.id);
    if (from < 0) return;
    if (next === null) {
      run("space.move", { id: w.id, index: sp.length });
      return;
    }
    const to = sp.findIndex((s) => s.id === next);
    if (to < 0 || pins.has(next)) return;
    run("space.move", { id: w.id, index: from < to ? to : to + 1 });
  }

  pinButton(w, pinned, t) {
    return div()
      .id(`pin-${w.id}`)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.accent))
      .tooltip(pinned ? "Unpin" : "Pin to the top")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.togglePin(w);
        // 行がポインタの下から動き、ホバーが外れた知らせは来ない
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${pinned ? "pin-off" : "pin"}.svg`).size(13));
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t, roomy) {
    const raw = g.bare ? "" : g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    // bare ルートは親としてツリーの先頭に立ち、名前と下の行でリポジトリが分かるので出さない
    const repo = tree || g.bare || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where && roomy ? SIDE_MIN : 0)
      .overflow_hidden()
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)))
      .children([this.ghBadge(g, t)].filter(Boolean));
  }

  toggleMachine(m) {
    if (this.folded.has(m)) this.folded.delete(m);
    else this.folded.add(m);
    localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
  }

  // リポジトリの worktree を畳むボタン。押しても行のクリック (スペースの選択・並べ替え) にはしない
  foldButton(w, repo, kids, t) {
    const folded = this.reposFolded.has(repo);
    return h_flex()
      .id(`fold-${w.id}`)
      .flex_none()
      .gap(3)
      .px(3)
      .items_center()
      .rounded(4)
      .text_size(11)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.accent))
      .tooltip(folded ? `Show ${kids} worktrees` : "Hide worktrees")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (folded) this.reposFolded.delete(repo);
        else this.reposFolded.add(repo);
        localStorage.setItem("repos.folded", JSON.stringify([...this.reposFolded]));
        cx.notify();
      })
      .when(folded, (el) => el.child(String(kids)))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none());
  }

  row({ w, i, g, tree, kids, pinned }, t) {
    const on = w.active;
    const roomy = !(kids > 0) && this.hovered !== w.id;
    const name = tree && g && w.name.startsWith(`${g.name}/`) ? w.name.slice(g.name.length + 1) : w.name;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : t[color];
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .pl(16)
      .pr(8)
      .h(28)
      .flex_none()
      .justify_center()
      .rounded(8)
      .child(wash(`space-${w.id}-selected`, t.selected, on, 8))
      .child(wash(`space-${w.id}-hover`, t.hover, !on && this.hovered === w.id, 8))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((e, cx) => {
        // 一覧の外で放したドラッグは知らせが来ないので、ボタンが離れていれば終わったとみなす
        if (this.pressed !== null && e.pressed_button !== "left") {
          this.pressed = null;
          this.over = null;
          cx.notify();
          return;
        }
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      // メニューが前に出ると、Esc で閉じたあとにポインタが離れた知らせが来ず、触れた色とピンのボタンが残る。開くときに消しておく
      .on_mouse_down("right", (_e, cx) => {
        this.hovered = null;
        cx.notify();
        this.menu(w);
      })
      .on_hover((on, cx) => {
        if (on) this.hovered = w.id;
        else if (this.hovered === w.id) this.hovered = null;
        cx.notify();
      })
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(4).bg(fill).items_center().justify_center().text_size(11).font_bold().text_color(t.accent_foreground).child(spaceAvatar(w.name))))
          .child(melt(`space-${w.id}-name`, name).flex_initial().min_w(roomy ? SIDE_MIN : 0).text_color(t.foreground))
          .child(g ? this.gitTail(g, tree, name, t, roomy) : div().flex_1())
          .when(kids > 0, (el) => el.child(this.foldButton(w, g.repo, kids, t)))
          .when(this.hovered === w.id, (el) => el.child(this.pinButton(w, pinned, t))),
      )
      // 花びらは Nerd Font の字形で、UI のフォントには無いので端末のフォントで描く。行の作りを変えないよう左の余白に重ねる
      .when(on, (el) => el.child(div().absolute().left(3).top(0).bottom(0).flex().items_center()
        .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent).child(PETAL))))
      .children(jumpBadge(`space:${w.id}`));
  }

  // 印の場所はいつも取っておき、印の有無で番号が動かないようにする (エージェントのレールと同じ並び)
  compact({ w, i }, t) {
    const mark = w.status ? stateMark(t, w.status, w.id) : null;
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .px(3)
      .gap(2)
      .rounded(8)
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(h_flex().w(9).flex_none().justify_center().children(mark ? [mark] : []))
      .children(jumpBadge(`space:${w.id}`)));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(30).pl(16).pr(10).items_center().justify_between().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        // hover の text_color は子の svg に届かない (herdr-app 0.1.20) ので、触れているボタンを覚えて svg に色を付ける
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(8).hover(s => s.bg(t.hover))
          .on_hover((on, cx) => { if (on) this.hot = "space-new"; else if (this.hot === "space-new") this.hot = null; cx.notify(); })
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14).text_color(this.hot === "space-new" ? t.accent : t.dim))))
      // ID が無いと、行に触れるたびの描き直しでスクロールバーの「マウスが乗っている」状態が消え、バーが出たり消えたりする
      .child(v_flex().id("sp-list").flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        // herdr-app 0.1.21 は大きさが変わらなくても知らせてくる (スクロールの後など)。そのたびに戻すと、スクロールしても選んでいる行へ引き戻される
        .on_size_change((size, cx) => {
          const last = this.listSize;
          if (last && Math.abs(last.width - size.width) < 0.5 && Math.abs(last.height - size.height) < 0.5) return;
          this.listSize = size;
          if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); }
        })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list));
  }
}
