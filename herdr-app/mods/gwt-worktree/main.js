// Worktree dialog: { space, action: "new" | "open" | "remove" } or
// { folder, machine } for a repo without a space; optional { branch, tab, argv }.
//
// herdr-app 0.1.20 の同梱 worktree mod (Apache-2.0) を `mod.clone` で複製し、普通の clone では git-wt と同じ
// <repo>/.wt/<ブランチ名> に、gwt-init の構成 (<project>/.git が実体の bare リポジトリ) では <project>/<ブランチ名> に
// worktree を作るようにしたもの。
// 同梱版からの変更 (本家の更新を取り込むときに見比べる箇所):
//   - 作成先を settings.json の worktrees.directory ではなく、普通の clone では <repo>/.wt/ にし、そこに
//     git-wt と同じ .gitignore を置く。gwt-init の構成では <project>/ にする
//   - bare ルート (<project> そのもの) のスペースからも、作成・開く・削除ができる
//   - 本体の clone や bare ルートから削除するときは、一覧から消す worktree を選ぶ
//   - 削除で空になった親フォルダを消すとき、git-wt が置く .gitignore と README.md だけが残ったものも空とみなす
//   - 削除のとき、マージ済みならブランチも消せる (b で切り替える)
//   - 作成のとき、元にするブランチ (from) と置き場所 (folder) を指定できる。置き場所の候補は
//     このフォルダの folders.json に書く
//   - 文字の大きさを DESIGN.md の 11・12・13・15 にそろえる
//   - 行の高さと角丸を DESIGN.md (1 行は 28、2 行は 44、見出しは 30、角丸 8) にそろえる
//   - 入力欄を DESIGN.md (角丸 9 の枠で塗らない、ふだんは border) にそろえる
//   - 選んでいる行を DESIGN.md (selected と頭の花びら) にそろえる

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, exec, home, appHome, readTextFile, notify, settings } from "herdr";

// 選んでいる行の花びら (DESIGN.md の選択の印)。Nerd Font の字形で UI のフォントには無いので端末のフォントで描き、
// 行の作りを変えないよう左の余白に重ねる
const petal = (t) => div().absolute().left(3).top(0).bottom(0).flex().items_center()
  .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(14).text_color(t.accent).child("\u{f1885}"));

const FOLDERS_FILE = `${appHome()}/mods/gwt-worktree/folders.json`;
// 普通の clone の worktree の置き場所 (<repo>/.wt)。git-wt の wt.basedir の既定値と同じにし、どちらで作っても同じ場所に並べる
const WT_DIR = ".wt";
// git-wt が worktree の親フォルダに置くファイル (v0.30.0 の initBaseDir の中身そのまま)。これだけが残ったフォルダは空として
// 片付け、中身が違えば人が書き足したものとして残す
const GIT_WT_FILES = [
  [".gitignore", "*\n"],
  ["README.md", "# Git worktrees added by `git wt`\n\nThis directory contains Git worktrees created with `git wt`.\n\n- Do NOT edit files here from parent directory contexts.\n- Each subdirectory is an independent Git worktree and should be opened\n  and operated on directly.\n- Depending on your configuration, this directory may be placed under a Git repository.\n  A `.gitignore` file ensures everything under it is ignored in that case.\n"],
];
const FIELDS = ["branch", "from", "folder"];
const LIST_MAX = 5;

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, all = panes()) {
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

function absolute(directory, userHome, what) {
  let path = directory.trim().replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = userHome.replace(/\\/g, "/").replace(/\/$/, "") + path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) throw new Error(`${what} must be an absolute path or start with ~/.`);
  return path.replace(/\/+$/, "");
}
async function folderChoices() {
  const raw = await readTextFile(FOLDERS_FILE);
  if (raw === null) return [];
  const folders = JSON.parse(raw)?.folders;
  if (!Array.isArray(folders) || folders.some((f) => typeof f !== "string" || !f.trim())) throw new Error('folders.json: "folders" must be a list of paths.');
  return folders;
}
async function refsOf(repo, on) {
  const r = await git(repo.main, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(refname:short)%09%(committerdate:unix)", "refs/heads", "refs/remotes"], on);
  if (!r.ok) throw new Error(r.err || "git for-each-ref failed.");
  return r.out.split("\n").filter(Boolean).map((l) => l.split("\t"))
    .filter(([full]) => !full.endsWith("/HEAD"))
    .map(([, name, at]) => ({ name, at: Number(at) || 0 }));
}
// Home as ~ (git says C:/Users/x where Windows says C:\Users\x).
const tilde = (path, userHome) => {
  const [p, h] = [path, userHome].map((s) => s.replace(/\\/g, "/"));
  return p.startsWith(h) ? `~${p.slice(h.length)}` : path;
};
const slug = (branch) => {
  const normalized = branch.normalize("NFC");
  const name = normalized.split("/")
    .map((part) => part.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, ""))
    // git が弾く前に作られるパスを出すので、. や .. で置き場所の外に出ないよう落とす
    .filter((part) => part && !/^\.+$/.test(part)).join("/");
  if (name) return name;
  // Hash the original name so symbol-only branches do not share a folder.
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
};
const ago = (s) => {
  const d = Date.now() / 1000 - s;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};

// Every checkout of a repo (`git worktree list`), the main one first, then
// the most recently committed: { path, branch, main, at }.
async function checkouts(repo, on) {
  const [list, refs] = await Promise.all([
    git(repo.main, ["worktree", "list", "--porcelain"], on),
    git(repo.main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"], on),
  ]);
  if (!list.ok) throw new Error(list.err || "git worktree list failed.");
  const when = new Map(refs.out.split("\n").map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) || 0]));
  const out = [];
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    // gwt の構成では bare が先頭に来て飛ばされ、どの worktree も対等なので、メインの印を付けない
    out.push({ path, branch, main: !repo.gwt && out.length === 0, at: branch ? (when.get(branch) ?? 0) : 0 });
  }
  return out.sort((a, b) => b.main - a.main || b.at - a.at);
}

// The space showing a checkout: its first terminal is in it (the deepest checkout wins).
function spaceOf(path, all, on, spaceList, paneList) {
  const inside = (p, dir) => p === dir || p.startsWith(dir + "/");
  return spaceList.find((s) => (s.machine ?? null) === (on ?? null) && (() => {
    const at = place(s, paneList)?.replace(/\\/g, "/");
    if (!at || !inside(at, path)) return false;
    return !all.some((c) => c.path !== path && c.path.length > path.length && inside(at, c.path));
  })());
}

async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

// Removes `dirs` in order while each is empty, stopping at the first one that isn't.
// git on Windows gives C:/ paths; those go to PowerShell, whose rmdir would
// delete a non-empty folder after a prompt.
// git-wt は WSL の mise にしか入れていないので、PowerShell の側では GIT_WT_FILES を空とみなさない
async function pruneEmpty(dirs, on) {
  if (!dirs.length) return { ok: true, err: "" };
  const [[gitignore, ignored], [readme, notice]] = GIT_WT_FILES;
  const r = /^[A-Za-z]:\//.test(dirs[0])
    ? await exec("powershell.exe", ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'; foreach ($d in @(${dirs.map((d) => `'${d.replaceAll("'", "''")}'`).join(", ")})) { if (-not (Test-Path -LiteralPath $d -PathType Container) -or (Get-ChildItem -LiteralPath $d -Force | Select-Object -First 1)) { break }; [IO.Directory]::Delete($d) }`], { on })
    : await exec("sh", ["-c", [
      'g=$1 gc=$2 r=$3 rc=$4; shift 4',
      'for d; do',
      '  [ -d "$d" ] && [ -z "$(ls -A -- "$d" | grep -vxF -e "$g" -e "$r")" ] || exit 0',
      '  [ ! -e "$d/$g" ] || printf %s "$gc" | cmp -s - "$d/$g" || exit 0',
      '  [ ! -e "$d/$r" ] || printf %s "$rc" | cmp -s - "$d/$r" || exit 0',
      '  rm -f -- "$d/$g" "$d/$r" && rmdir -- "$d" || exit 1',
      'done',
    ].join("\n"), "sh", gitignore, ignored, readme, notice, ...dirs], { on });
  return { ok: r.code === 0, err: (r.stderr ?? r.stdout ?? "").trim() };
}

// 本体の作業ツリーの中に置く worktree を、本体の git status に出さない。中身は git-wt が置くものと同じにする
async function ignoreAll(dir, on) {
  const [[name, content]] = GIT_WT_FILES;
  const r = /^[A-Za-z]:\//.test(dir)
    ? await exec("powershell.exe", ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'; $d = '${dir.replaceAll("'", "''")}'; $f = Join-Path $d '${name}'; [IO.Directory]::CreateDirectory($d) | Out-Null; if (-not (Test-Path -LiteralPath $f)) { [IO.File]::WriteAllText($f, '${content.replace("\n", "")}' + [char]10) }`], { on })
    : await exec("sh", ["-c", 'mkdir -p -- "$1" && { [ -e "$1/$2" ] || printf %s "$3" > "$1/$2"; }', "sh", dir, name, content], { on });
  return { ok: r.code === 0, err: (r.stderr ?? r.stdout ?? "").trim() };
}

// The submodule repos git keeps for a checkout (nested ones too, checked out
// or not): { name, dir, pinned }. `config` is the args that read its
// .gitmodules; `pinned` is the commit its parent records ("" if none).
async function modules(gitDir, config, on, out = [], parent = "") {
  const keys = await git(gitDir, ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"], on);
  if (!keys.ok) return out; // no .gitmodules, or no submodules in it
  // -z: "key\nvalue" records ended by NUL, so names and paths may hold spaces.
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"], on)).ok) continue; // never checked out
    const pinned = await git(gitDir, ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`], on);
    // Names are only unique within their parent: nested ones carry its name.
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out : "" });
    if ((await git(gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"], on)).ok) await modules(dir, ["--blob", "HEAD:.gitmodules"], on, out, `${parent + name}/`);
  }
  return out;
}

// The worktree's submodules, and the names of those with commits that exist
// nowhere else: not on a remote, and not the commit the parent pins (git
// fetches that by hash, so it is often on no remote branch here).
async function submodules(top, on) {
  const gitDir = await git(top, ["rev-parse", "--absolute-git-dir"], on);
  if (!gitDir.ok) throw new Error(gitDir.err || "git rev-parse failed.");
  const mods = await modules(gitDir.out, ["--file", `${top}/.gitmodules`], on);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(gitDir.out, ["--git-dir", m.dir, "rev-list", "-n1", "--all", "--not", "--remotes", ...(m.pinned ? [m.pinned] : [])], on);
    if (!local.ok) throw new Error(local.err || `Couldn't check submodule ${m.name}.`);
    if (local.out) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

// The repo a folder belongs to: its main checkout and name, and whether
// the folder is itself a linked worktree. null outside git.
// gwt: <project>/.git が実体の bare (gwt-init の構成)。top は bare ルートでは null
async function repoOf(folder, on) {
  const [top, common] = await Promise.all([
    git(folder, ["rev-parse", "--show-toplevel"], on),
    git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on),
  ]);
  if (!common.ok) {
    if (/^fatal: not a git repository\b/i.test(common.err)) return null;
    throw new Error(common.err || "git rev-parse --git-common-dir failed.");
  }
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  // A bare repo hidden beside its worktrees (<project>/.bare) is named after its project.
  const parts = main.split("/"), name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  // worktree の中で聞くと --is-bare-repository は false になるため、共通の git フォルダに聞く
  const gwt = common.out.endsWith("/.git") && (await git(folder, ["--git-dir", common.out, "rev-parse", "--is-bare-repository"], on)).out === "true";
  // bare ルートには作業ツリーが無く、--show-toplevel が失敗する
  if (!top.ok && !gwt) throw new Error(top.err || "git rev-parse --show-toplevel failed.");
  return { top: top.ok ? top.out : null, main, name, linked: top.ok && main !== top.out, gwt };
}

export default class Worktree extends View {
  init(_props, cx) {
    this.on = this.space()?.machine;
    this.userHome = this.on ? null : home();
    this.opening = props()?.action === "open";
    this.text = props()?.branch ?? "";
    this.list = undefined; // open: the checkouts, once read
    this.at = 0;
    this.input = InputState.new({ value: this.text, placeholder: this.opening || props()?.action === "remove" ? "filter worktrees" : "branch name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; this.at = 0; if (this.creating && this.repo) this.ghostFolder(this.repo, cx); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.go(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.creating = !this.opening && props()?.action !== "remove";
    if (this.creating) {
      this.field = "branch";
      this.bases = [];
      this.fromAt = 0;
      this.fromInput = this.fieldInput("from", "filter branches");
      this.fromInput.on("change", (_e, cx) => { this.fromAt = 0; this.error = ""; cx.notify(); });
      this.folders = [];
      this.folderAt = 0;
      this.folderInput = this.fieldInput("folder", "…");
      this.folderInput.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
      this.watchFocus("branch", this.input);
    }
    this.handle = cx.focus_handle();
    this.handle.focus(); // the root is mounted from the first frame: keep the keyboard here while loading
    if (props()?.action !== "remove") this.input.focus();
    this.busy = false;
    this.error = "";
    this.repo = undefined; // undefined: looking, null: not in git
    this.dirty = false;
    this.unpushed = [];
    this.picking = false; // remove: bare ルートから、消す worktree を一覧で選んでいる
    this.target = null; // remove: 消す worktree { path, branch }
    this.dropBranch = false;
    cx.spawn(async (cx) => {
      try {
        if (this.on) {
          let result;
          try { result = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.on }); } catch {}
          if (!result || result.code !== 0 || !result.stdout.trim()) result = await exec("powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], { on: this.on });
          if (result.code !== 0 || !result.stdout.trim()) throw new Error("Could not find the remote home folder.");
          this.userHome = result.stdout.trim().replace(/\\/g, "/");
        }
        this.folder = props()?.folder || place(this.space()) || this.userHome;
        // The repo is set last: Enter does nothing until the warnings it consents to are known.
        const repo = await repoOf(this.folder, this.on);
        if (repo && this.creating) {
          const head = await git(repo.top ?? repo.main, ["symbolic-ref", "-q", "--short", "HEAD"], this.on);
          const current = head.ok ? head.out : null;
          this.bases = [
            { name: current ?? "HEAD", ref: "HEAD", note: "current" },
            ...(await refsOf(repo, this.on)).filter((r) => r.name !== current).map((r) => ({ name: r.name, ref: r.name, note: r.at ? ago(r.at) : "" })),
          ];
          const choices = (await folderChoices()).map((f) => absolute(f.replaceAll("{repo}", repo.name), this.userHome, "folders.json"));
          this.folders = [...new Set([this.homeOf(repo), ...choices])];
          this.ghostFolder(repo, cx);
        }
        if (repo && props().action === "remove") {
          if (repo.linked) {
            const branch = await git(repo.top, ["symbolic-ref", "-q", "--short", "HEAD"], this.on);
            await this.aim({ path: repo.top, branch: branch.ok ? branch.out : null });
          } else {
            this.picking = true;
            this.list = (await checkouts(repo, this.on)).filter((c) => !c.main);
          }
        }
        if (repo && this.opening) this.list = await checkouts(repo, this.on);
        this.repo = repo;
        cx.notify();
        // The list (and with it the filter input) only mounts once loading is
        // done, so the keyboard must move there now — a focus call made while
        // loading lands on nothing and the dialog stays keyboard-dead.
        this.handle.focus();
        if (props().action !== "remove" || this.picking) cx.timer.after(100, () => this.input.focus());
        if (props().branch) await this.work(cx);
      } catch (error) { this.repo = null; this.error = String(error); cx.notify(); }
    });
  }

  space() {
    const p = props() ?? {};
    return spaces().find((s) => s.id === p.space) ?? (p.folder ? { folder: p.folder, machine: p.machine ?? null, name: "" } : undefined);
  }

  close() {
    closeOverlay(props().overlay);
  }

  // 一覧を出している間 (開く・消す worktree を選ぶ) の Enter は key() が受ける
  listing() {
    return this.opening || (this.picking && !this.target);
  }

  // 消す worktree を決め、失うものがあるかを先に調べておく (Enter はその警告への同意になる)
  async aim(c) {
    this.dirty = (await git(c.path, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on)).out !== "";
    this.unpushed = (await submodules(c.path, this.on)).unpushed;
    this.target = { path: c.path, branch: c.branch };
  }

  pick(c, cx) {
    if (!c || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try { await this.aim(c); } catch (error) { this.error = String(error); }
      this.busy = false;
      this.handle.focus();
      cx.notify();
    });
  }

  go(cx) {
    if (this.busy || !this.repo || this.listing()) return;
    cx.spawn(async (cx) => this.work(cx));
  }

  async work(cx) {
    const remove = props()?.action === "remove";
    if (this.busy || !this.repo || (remove && !this.target)) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    try { this.error = remove ? await this.remove(cx) : await this.create(); }
    catch (error) { this.error = String(error); }
    this.busy = false;
    if (!this.error) this.close();
    cx.notify();
  }

  async create() {
    const branch = this.text.trim();
    if (!branch) return "Type a branch name.";
    const base = this.fromMatches()[this.fromAt];
    if (!base) return `No branch matches ${this.fromInput.value().trim()}.`;
    const from = base.ref === "HEAD" ? "" : base.ref;
    const folder = this.folderOf(this.folderInput.value());
    const path = `${folder}/${slug(branch)}`;
    const cwd = this.repo.top ?? this.repo.main;
    const exists = (await git(this.repo.main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], this.on)).ok;
    if (exists && from) return `Branch ${branch} already exists, so it can't start from ${from}. Choose the current branch in "from" to check it out.`;
    if (!this.repo.gwt && folder === `${this.repo.main}/${WT_DIR}`) {
      const ignored = await ignoreAll(folder, this.on);
      if (!ignored.ok) return ignored.err || `Couldn't write ${folder}/${GIT_WT_FILES[0][0]}.`;
    }
    // リモートのブランチを元にすると、git は新しいブランチの upstream をそれにしてしまい、
    // pull や push が元のブランチ (例: origin/main) に向く
    const add = exists ? ["worktree", "add", path, branch] : ["worktree", "add", "--no-track", "-b", branch, path, from || "HEAD"];
    const r = await git(cwd, add, this.on, 600_000);
    if (!r.ok) return r.err || "git worktree add failed.";
    const p = props();
    // Leave spaces unnamed so they follow the checkout folder and nest under the repo.
    run("space.new", { folder: path, machine: this.on ?? "", tab: p.tab, argv: p.argv });
    return "";
  }

  // 新しい worktree を置くフォルダ
  home() {
    return this.homeOf(this.repo);
  }

  homeOf(repo) {
    return repo.gwt ? repo.main : `${repo.main}/${WT_DIR}`;
  }

  folderOf(text) {
    return text.trim() ? absolute(text.replaceAll("{repo}", this.repo.name), this.userHome, "Folder") : this.home();
  }

  fieldInput(name, placeholder, value = "") {
    const input = InputState.new({ placeholder, value });
    input.on("submit", (_e, cx) => this.go(cx));
    this.watchFocus(name, input);
    return input;
  }

  watchFocus(name, input) {
    input.on("focus", (_e, cx) => { this.field = name; cx.notify(); });
    input.on("blur", (_e, cx) => { if (this.field === name) this.field = null; cx.notify(); });
  }

  // プレースホルダーは作った後に変えられないため、作られる場所が変わるたびに欄を作り直す
  ghostFolder(repo, cx) {
    const branch = this.text.trim();
    const ghost = tilde(`${this.homeOf(repo)}/${branch ? slug(branch) : ""}`, this.userHome);
    if (ghost === this.folderGhost) return;
    this.folderGhost = ghost;
    const old = this.folderInput;
    this.folderInput = this.fieldInput("folder", ghost, old.value());
    this.folderInput.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
    // 今のフレームはまだ古い欄を描いている
    cx.timer.after(0, () => old.release());
  }

  inputOf(name) {
    return { branch: this.input, from: this.fromInput, folder: this.folderInput }[name];
  }

  fromMatches() {
    const q = this.fromInput.value().trim().toLowerCase();
    return this.bases.filter((b) => !q || b.name.toLowerCase().includes(q));
  }

  createKey(e, cx) {
    if (e.key === "tab") {
      const at = Math.max(0, FIELDS.indexOf(this.field));
      this.inputOf(FIELDS[(at + (e.modifiers.shift ? FIELDS.length - 1 : 1)) % FIELDS.length]).focus();
    } else if ((e.key === "down" || e.key === "up") && this.field === "from") {
      const n = this.fromMatches().length;
      if (!n) return;
      this.fromAt = (this.fromAt + (e.key === "down" ? 1 : n - 1)) % n;
    } else if ((e.key === "down" || e.key === "up") && this.field === "folder") {
      const n = this.folders.length;
      if (!n) return;
      this.folderAt = (this.folderAt + (e.key === "down" ? 1 : n - 1)) % n;
      this.folderInput.set_value(this.folderAt === 0 ? "" : tilde(this.folders[this.folderAt], this.userHome));
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  shown() {
    const f = this.text.trim().toLowerCase();
    return (this.list ?? []).filter((c) => !f || `${c.branch ?? ""} ${c.path}`.toLowerCase().includes(f));
  }

  open(c) {
    if (!c) return;
    this.close();
    const s = spaceOf(c.path, this.list, this.on, spaces(), panes());
    if (s) run("space.select", { id: s.id });
    else run("space.new", { folder: c.path, machine: this.on ?? "" });
  }

  async remove(cx) {
    const path = this.target.path;
    const s = this.picking ? spaceOf(path, this.list, this.on, spaces(), panes()) : this.space();
    const status = await git(path, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], this.on);
    if (!status.ok) return status.err || "git status failed.";
    // git refuses a worktree with submodules unless forced, because their
    // history goes with it. The popup already showed what's at risk; only
    // risk that appeared since it opened gets one more warning.
    const { mods, unpushed } = await submodules(path, this.on);
    const changed = (status.out && !this.dirty) || unpushed.some((name) => !this.unpushed.includes(name));
    this.dirty ||= status.out !== "";
    this.unpushed = [...new Set([...this.unpushed, ...unpushed])];
    if (changed) return "It changed since this opened. Enter again removes it anyway.";
    const list = await git(this.repo.main, ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"], this.on);
    if (!list.ok) return list.err || "git worktree list failed.";
    const checkout = list.out.split(/\n\n+/).map((record) => record.split("\n"))
      .find(([line]) => line === `worktree ${path}`);
    const lock = checkout?.find((field) => field === "locked" || field.startsWith("locked "));
    if (lock) return lock === "locked" ? "This worktree is locked." : `This worktree is locked: ${lock.slice(7)}`;

    if (s?.id) {
      const tabs = new Set(s.tabs.map((tab) => tab.id));
      this.closingTerminals = new Set(panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => p.terminal));
      run("space.close", { id: s.id, confirmed: true });
    }
    // Closing the space queues the kills. Wait for its programs to stop writing.
    const deadline = Date.now() + 10_000;
    while (this.closingTerminals?.size && terminals().some((t) => t.state === "live" && this.closingTerminals.has(t.address))) {
      if (Date.now() >= deadline) return "The space's terminals haven't stopped yet. Press Enter to check again.";
      await cx.sleep(50);
    }
    const force = this.dirty || mods.length > 0;
    const r = await git(this.repo.main, ["worktree", "remove", ...(force ? ["--force"] : []), path], this.on, 600_000);
    if (!r.ok) return r.err || "git worktree remove failed.";
    // worktree はもう消えているので、親フォルダやブランチを消せなくてもダイアログには残さず知らせるだけにする
    const pruned = await pruneEmpty(this.branchFolders(path), this.on);
    if (!pruned.ok) notify({ title: "Kept empty folders", body: pruned.err, level: "warning" });
    if (this.dropBranch && this.target.branch) {
      const b = await git(this.repo.main, ["branch", "-d", this.target.branch], this.on);
      if (!b.ok) notify({ title: `Kept branch ${this.target.branch}`, body: b.err, level: "warning" });
    }
    return "";
  }

  // ブランチ名の / から作られた親フォルダ (近い順)。置き場所そのものは含めない
  branchFolders(path) {
    const parts = this.target.branch ? slug(this.target.branch).split("/") : [];
    if (parts.length < 2 || !path.endsWith(`/${parts.join("/")}`)) return [];
    return parts.slice(1).map((_, i) => path.split("/").slice(0, -(i + 1)).join("/"));
  }

  toggleBranch(cx) {
    if (!this.target?.branch) return;
    this.dropBranch = !this.dropBranch;
    cx.notify();
  }

  key(e, cx) {
    if (e.key === "escape") return this.close();
    if (this.listing()) {
      const n = this.shown().length;
      if (e.key === "enter") this.opening ? this.open(this.shown()[this.at]) : this.pick(this.shown()[this.at], cx);
      else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (this.creating) return this.createKey(e, cx);
    if (props()?.action !== "remove") return;
    if (e.key === "enter") return this.go(cx);
    if (e.key === "b") {
      cx.stop_propagation();
      this.toggleBranch(cx);
    }
  }

  renderOpen(t) {
    const r = this.repo;
    const rows = this.shown();
    const all = this.list ?? [];
    const spaceList = spaces();
    const paneList = panes();
    const row = (c, i) => {
      const on = i === this.at;
      const there = spaceOf(c.path, all, this.on, spaceList, paneList);
      return v_flex()
        .id(`wt-${i}`)
        .relative()
        .flex_none()
        .h(44)
        .pl(16)
        .pr(10)
        .justify_center()
        .rounded(8)
        .cursor_pointer()
        .when(on, (el) => el.bg(t.selected).child(petal(t)))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => this.opening ? this.open(c) : this.pick(c, cx))
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.branch ?? "detached"))
            .when(c.main, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("main checkout")))
            .when(Boolean(there), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("open")))
            .when(!there && c.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(c.at)))),
        )
        .child(div().truncate().text_size(11).text_color(t.dim).child(tilde(c.path, this.userHome ?? "")));
    };
    const count = rows.length === all.length ? `${all.length} checkouts` : `${rows.length}/${all.length} checkouts`;
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(`${this.opening ? "Open" : "Remove"} worktree${r ? ` of ${r.name}` : ""}`)).child(div().text_size(11).text_color(t.dim).child(r ? count : "")))
      .when(r === undefined || (r && this.list === undefined), (el) => el.child(div().text_color(t.muted).child("\u2026")))
      .when(r === null && !this.error, (el) => el.child(div().text_color(t.muted).child(`${this.folder ? tilde(this.folder, this.userHome ?? "") : "This folder"} is not in a git repository.`)))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(Boolean(r && this.list), (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(9).border(1).border_color(this.inputFocused ? t.accent : t.border).text_color(t.foreground))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("wt-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(rows.map(row))
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No matching worktrees."))),
              )
              .child(Scrollbar.vertical("wt-list").absolute().inset_0()),
          ),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child(`\u2191\u2193 choose \u00b7 \u21b5 ${this.opening ? "open" : "remove\u2026"} \u00b7 esc close`));
  }

  renderFields(el, t) {
    const box = (name) =>
      Input.new(this.inputOf(name))
        .h(32)
        .px(10)
        .items_center()
        .rounded(9)
        .border(1)
        .border_color(this.field === name ? t.accent : t.border)
        .text_color(t.foreground);
    const label = (text) => div().text_size(11).text_color(t.dim).child(text);
    const row = (id, on, text, note) =>
      h_flex()
        .id(id)
        .relative()
        .flex_none()
        .h(28)
        .pl(16)
        .pr(10)
        .gap(8)
        .items_center()
        .rounded(8)
        .when(on, (r) => r.bg(t.selected).child(petal(t)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(text))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(note));
    let target = "";
    try { if (this.text.trim() && this.folderInput.value().trim()) target = `→ ${tilde(`${this.folderOf(this.folderInput.value())}/${slug(this.text.trim())}`, this.userHome)}`; } catch (error) { target = error.message; }
    const matches = this.fromMatches();
    const base = matches[this.fromAt];
    const start = Math.max(0, this.fromAt - LIST_MAX + 1);
    const list =
      this.field === "from"
        ? matches.slice(start, start + LIST_MAX).map((b, i) => row(`wt-from-${start + i}`, start + i === this.fromAt, b.name, b.note))
        : this.field === "folder"
          ? this.folders.map((f, i) => row(`wt-folder-${i}`, i === this.folderAt, `${tilde(f, this.userHome)}/`, i === 0 ? "default" : ""))
          : [];
    return el
      .child(label("branch"))
      .child(box("branch"))
      .child(label(base ? `from: ${base.name}` : "from: (no match)"))
      .child(box("from"))
      .child(label("folder"))
      .child(box("folder"))
      .child(v_flex().children(list))
      .child(div().truncate().text_size(11).text_color(t.muted).child(target));
  }

  render(cx) {
    const t = theme();
    if (this.listing()) return this.renderOpen(t);
    const remove = props()?.action === "remove";
    const s = this.space();
    const r = this.repo;
    const what = this.picking ? this.target?.branch ?? "" : s?.name ?? "";
    const title = remove ? `Remove worktree ${what}?` : `New worktree${r ? ` of ${r.name}` : ""}`;
    const detail =
      r === undefined
        ? "…"
        : r === null
          ? `${this.folder ? tilde(this.folder, this.userHome) : "This folder"} is not in a git repository.`
          : remove
            ? !this.target
              ? "This is the repository's main checkout, not a worktree."
              : `Closes the space and deletes ${tilde(this.target.path, this.userHome)}.${this.dropBranch ? "" : " The branch stays."}`
            : "A branch that exists is checked out; a new one starts from the branch chosen in “from”.";
    const blocked = !r || (remove && !this.target);
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(title))
      .when(r !== null || !this.error, (el) => el.child(div().text_color(t.muted).child(detail)))
      .when(remove && this.dirty, (el) => el.child(div().text_color(t.blocked).child("It has uncommitted changes: they will be lost.")))
      .when(remove && this.unpushed.length > 0, (el) => el.child(div().text_color(t.blocked).child(`Submodule ${this.unpushed.join(", ")} has commits that aren't pushed anywhere: they will be lost.`)))
      .when(remove && Boolean(this.target?.branch), (el) => el.child(
        div()
          .id("wt-drop-branch")
          .cursor_pointer()
          .text_color(this.dropBranch ? t.foreground : t.muted)
          .on_click((_e, cx) => this.toggleBranch(cx))
          .child(`${this.dropBranch ? "\u2611" : "\u2610"} Also delete branch ${this.target?.branch} if it is merged (b)`),
      ))
      .when(!remove && !blocked, (el) => this.renderFields(el, t))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(
        h_flex()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .gap(6)
          .when(this.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
          .child(this.busy ? "working…" : blocked ? "esc close" : remove ? "↵ remove · esc cancel" : "tab next · ↑↓ choose · ↵ create · esc cancel"),
      );
  }
}
