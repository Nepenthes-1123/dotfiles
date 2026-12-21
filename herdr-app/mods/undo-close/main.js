// 閉じたペーンとタブを、端末を止めずに外しておき、閉じた順の逆に元へ戻す (Rex の Undo Close)。
// レイアウトに幅 0 のブロックとして置き、keys.json・wez-pane・wez-tabs から次のコマンドを受け取る:
//   undo-close.close[:<pane>]     ペーンを閉じる (省略時はフォーカスのあるペーン)
//   undo-close.close-tab[:<tab>]  タブを閉じる (省略時は今のタブ)
//   undo-close.undo               最後に閉じたものを戻す
// 戻せるのは閉じてから 60 秒の間、新しいほうから 32 個まで。mod のペーン (端末の無いペーン) は戻せない。

import { View, div } from "gpui-kit";
import { run, spaces, panes, terminals, hc, nextCommand, notify } from "herdr";

const HOLD_SECONDS = 60;
const MAX_ENTRIES = 32;

// 手元以外のマシンの ID は "vps/sp…" の形で、そのマシンのラベルには "/" より後ろを書く
const localId = (id) => id.slice(id.indexOf("/") + 1);
const quote = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;
const sleep = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));

// --rm で起動した端末は終わるとすぐ記録が消え、kill が終わらせた後に not_found で失敗する
async function end(verb, address) {
  const result = await hc([verb, address]);
  if (result.code === 0) return;
  let kind = null;
  try {
    kind = JSON.parse(result.stderr).error?.kind;
  } catch {}
  if (kind !== "not_found") throw new Error(`hc ${verb} ${address}: ${(result.stderr || result.stdout).trim()}`);
}

function placeOf(tabId) {
  for (const space of spaces()) {
    const tab = space.tabs.find((t) => t.id === tabId);
    if (tab) return { space, tab };
  }
  return null;
}

export default class UndoClose extends View {
  init(_props, cx) {
    // 新しいものが末尾
    this.entries = [];
    cx.spawn(async (cx) => {
      for (;;) {
        const command = String(await nextCommand());
        const at = command.indexOf(":");
        const [name, arg] = at < 0 ? [command, ""] : [command.slice(0, at), command.slice(at + 1)];
        this.command(name, arg, cx).catch((error) => notify({ title: `undo-close: ${name} に失敗しました`, body: String(error?.message ?? error), level: "error" }));
      }
    });
  }

  async command(name, arg, cx) {
    if (name === "close") await this.closePane(arg, cx);
    else if (name === "close-tab") await this.closeTab(arg, cx);
    else if (name === "undo") await this.undo(cx);
  }

  async closePane(paneId, cx) {
    const pane = panes().find((p) => (paneId ? p.pane === paneId : p.focused));
    if (!pane) return;
    if (!pane.terminal) {
      run("pane.close", { pane: pane.pane });
      return;
    }
    await this.park([pane.terminal], pane.tab, cx);
  }

  async closeTab(tabId, cx) {
    const id = tabId || spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id;
    if (!id) return;
    const addresses = panes().filter((p) => p.tab === id && p.terminal).map((p) => p.terminal);
    if (addresses.length === 0) {
      run("tab.close", { id });
      return;
    }
    await this.park(addresses, id, cx);
  }

  async park(addresses, tabId, cx) {
    const place = placeOf(tabId);
    if (!place) return;
    const { space, tab } = place;
    const entry = {
      space: space.id,
      tab: tab.id,
      // 最後のペーンを外すとタブ (最後のタブならスペースも) が消え、ラベルで作り直すと名前と位置が戻らないため控える
      spaceName: space.named ? space.name : null,
      spaceIndex: space.index,
      tabName: tab.named ? tab.name : null,
      tabIndex: tab.index,
      neighbor: null,
      terminals: addresses.map((address) => ({ address, waiter: null })),
    };
    for (const t of entry.terminals) run("terminal.park", { terminal: t.address });
    // 期限は mod のタイマーでなく herdr-core の端末で数える。mod のタイマーでは、アプリを閉じている間に
    // 外したままの端末を誰も終わらせない。戻すのが待ち役の起動より早いと戻した端末を終わらせてしまうので、
    // 戻す側は起動を待ってから止める
    for (const t of entry.terminals) t.waiter = this.startWaiter(t.address);
    this.entries.push(entry);
    while (this.entries.length > MAX_ENTRIES) {
      this.discard(this.entries.shift()).catch((error) => notify({ title: "undo-close: 古い端末を終わらせられません", body: String(error?.message ?? error), level: "error" }));
    }
    // 戻すときはここへ並べる。外した後にフォーカスが移ったペーンが、元の場所のいちばん近くにある
    await sleep(cx, 300);
    entry.neighbor = panes().find((p) => p.focused && p.tab === entry.tab)?.pane ?? null;
  }

  async startWaiter(address) {
    const a = quote(address);
    const result = await hc(["run", "--bg", "--rm", "--no-notify", "--no-parent", "--json", "--", "sh", "-c", `sleep ${HOLD_SECONDS} && { hc kill ${a}; hc rm ${a}; }`]);
    if (result.code !== 0) {
      notify({ title: "undo-close: 閉じた端末の期限を設定できません", body: `${address} は戻すまで動き続けます。\n${(result.stderr || result.stdout).trim()}`, level: "error" });
      return null;
    }
    return JSON.parse(result.stdout).address;
  }

  async stopWaiter(t) {
    const waiter = await t.waiter;
    if (waiter) await end("kill", waiter);
  }

  async discard(entry) {
    for (const t of entry.terminals) {
      await this.stopWaiter(t);
      await end("kill", t.address);
      await end("rm", t.address);
    }
  }

  async undo(cx) {
    while (this.entries.length > 0) {
      const entry = this.entries.pop();
      const live = new Set(terminals().filter((t) => t.state === "live").map((t) => t.address));
      const alive = entry.terminals.filter((t) => live.has(t.address));
      if (alive.length === 0) continue;
      for (const t of alive) await this.stopWaiter(t);
      try {
        await this.restore(entry, alive.map((t) => t.address), cx);
      } catch (error) {
        // 戻せなかった端末が、期限の無いまま隠れて残らないようにする。ラベルが付いた端末は
        // 遅れて画面に出るので、期限で終わらせない
        const labeled = new Set(terminals().filter((t) => t.labels?.["herdr.space"]).map((t) => t.address));
        const hidden = alive.filter((t) => !labeled.has(t.address));
        for (const t of hidden) t.waiter = this.startWaiter(t.address);
        if (hidden.length > 0) this.entries.push({ ...entry, terminals: hidden });
        throw error;
      }
      return;
    }
    notify({ title: "戻せるペーンがありません", level: "info" });
  }

  async restore(entry, addresses, cx) {
    // terminal.keep は今のペーンの右か下にしか付けられず、元の位置と向きは分からない
    const neighbor = entry.neighbor && panes().find((p) => p.pane === entry.neighbor && p.tab === entry.tab);
    if (addresses.length === 1 && neighbor) {
      run("pane.focus", { pane: neighbor.pane });
      run("terminal.keep", { terminal: addresses[0], place: "right" });
      return;
    }
    // タブやスペースが消えていると terminal.keep では元の場所に戻せない。印のラベルを付け直すと、
    // herdr-app が同じ ID でタブとスペースを作り直す (タブが残っていればその中に並ぶ)
    const before = placeOf(entry.tab);
    const spaceExisted = spaces().some((s) => s.id === entry.space);
    for (const address of addresses) {
      const result = await hc(["label", address, `herdr.space=${localId(entry.space)}`, `herdr.tab=${localId(entry.tab)}`]);
      if (result.code !== 0) throw new Error(`hc label ${address}: ${(result.stderr || result.stdout).trim()}`);
    }
    if (!(await this.shown(addresses, entry.tab, cx))) throw new Error(`${addresses.join(", ")} がタブに戻りません`);
    if (!spaceExisted) {
      if (entry.spaceName) run("space.rename", { id: entry.space, name: entry.spaceName });
      run("space.move", { id: entry.space, index: entry.spaceIndex });
    }
    if (!before) {
      if (entry.tabName) run("tab.rename", { id: entry.tab, name: entry.tabName });
      run("tab.move", { id: entry.tab, index: entry.tabIndex });
    }
    run("pane.focus", { terminal: addresses[0] });
  }

  // ラベルは herdr-core を通って遅れて届く
  async shown(addresses, tabId, cx) {
    for (let i = 0; i < 50; i++) {
      const inTab = new Set(panes().filter((p) => p.tab === tabId).map((p) => p.terminal));
      if (addresses.every((a) => inTab.has(a))) return true;
      await sleep(cx, 100);
    }
    return false;
  }

  render() {
    return div();
  }
}
