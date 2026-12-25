// Ctrl+クリックした .md を、クリックしたペーンの右に開く。
// 同じタブに md-view のペーンがあれば閉じてから開き、読むためのペーンを 1 つに保つ。

import { panes, run } from "herdr";

export function handleLink({ link, source }) {
  if (link.kind !== "file" || !link.path) return "pass";
  for (const p of panes()) if (p.mod === "md-view" && p.tab === source.tab) run("pane.close", { pane: p.pane });
  run("pane.split", {
    direction: "right",
    ...(source.pane ? { pane: source.pane } : {}),
    mod: "md-view",
    props: { file: link.path, machine: source.machine },
  });
  return "handled";
}
