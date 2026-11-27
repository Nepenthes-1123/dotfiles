// WezTerm の背景で左下に流していた透過アニメーション (background.lua の 3 層目)。
// wez-status が枠なしのウィンドウとして開き、props で画像のパスと大きさを渡す。
// 素材は非公開の dotfiles-assets にあり、GPUI は APNG を動かさないためアニメーション WebP を使う。
// 押してもクリックを止めないので、ドラッグで好きな位置に動かせる (位置は herdr-app が覚える)。

import { View, div, image } from "gpui-kit";
import { props } from "herdr";

export default class SdAnim extends View {
  render() {
    const p = props() ?? {};
    // herdr-app check や、wez-status 以外から開かれたときは props が無いので何も描かない
    if (!p.path) return div();
    return image(p.path).w(p.width ?? 150).h(p.height ?? 200).opacity(p.opacity ?? 0.4);
  }
}
