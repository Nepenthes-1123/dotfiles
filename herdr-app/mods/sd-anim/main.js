// WezTerm の背景で左下に流していた透過アニメーション (background.lua の 3 層目)。
// layouts/wezterm.json のサイドバーの下部にブロックとして置き、props で画像のパス・大きさ・濃さを受け取る。
// 素材は非公開の dotfiles-assets にあり、GPUI は APNG を動かさないためアニメーション WebP を使う。
// image() はアプリのフォルダからの相対パスしか読まない (絶対パスと .. は拒否される) ため、
// dot.sh (herdr_app_assets_link) が素材へのリンクを assets/ に張っている。
// 一覧の後ろに敷く背景にしないのは、herdr-app 0.1.18 ではできないため。ノードの background 画像は
// id の無い img で描かれて動かず (GPUI は id のある img だけを動かす)、大きさもノード全体の cover/contain
// だけで濃さも指定できない。ノードはどれも overflow_hidden なので、隣のノードの後ろにも回り込めない。

import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, layout, appHome, checking, run } from "herdr";
import * as fs from "fs/promises";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class SdAnim extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (!p.path || checking()) return;
    // 素材が無い環境 (dotfiles-assets を clone していない) では、空のブロックが場所を取らないよう隠す。
    // WezTerm の file_exists と同じく、無いことはエラーにしない
    cx.spawn(async () => {
      if (!(await fs.exists(`${appHome()}/${p.path}`))) run("layout.hide", { id: "sd-anim" });
    });
  }

  render() {
    const p = props() ?? {};
    const width = p.width ?? 150;
    // サイドバーを細いレールに畳んでいるときは収まらないので描かない
    const sidebar = find(layout(), "sidebar")?.size?.px ?? Infinity;
    if (!p.path || sidebar < width) return div().size_full();
    return h_flex()
      .size_full()
      .justify_center()
      .items_end()
      .child(image(p.path).w(width).h(p.height ?? 200).opacity(p.opacity ?? 0.4));
  }
}
