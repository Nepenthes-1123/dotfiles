// Ctrl+クリックした画像と CSV・TSV を、クリックしたペーンの右に開く。
// 同じタブに file-view のペーンがあれば閉じてから開き、見るためのペーンを 1 つに保つ。

import { panes, run } from "herdr";

export function handleLink({ link, source }) {
  // 別のマシンのファイルは path が null。画像は手元へ写せないので、ほかの開き方に任せる
  if (link.kind !== "file" || !link.path) return "pass";
  for (const p of panes()) if (p.mod === "file-view" && p.tab === source.tab) run("pane.close", { pane: p.pane });
  run("pane.split", {
    direction: "right",
    ...(source.pane ? { pane: source.pane } : {}),
    mod: "file-view",
    props: { file: link.path, machine: source.machine },
  });
  return "handled";
}
