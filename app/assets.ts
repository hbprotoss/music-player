/* ==========================================================================
   拾音 SHIYIN · 图标与预设封面资源（SVG 以 tintColor 着色）
   ========================================================================== */
import type { ImageAsset } from "nsh";
import type { ArtId } from "./lib/avatars";

import arrowRight from "./assets/icons/arrow-right.svg";
import check from "./assets/icons/check.svg";
import chevDown from "./assets/icons/chev-down.svg";
import chevLeft from "./assets/icons/chev-left.svg";
import chevRight from "./assets/icons/chev-right.svg";
import close from "./assets/icons/close.svg";
import disc from "./assets/icons/disc.svg";
import drag from "./assets/icons/drag.svg";
import headphones from "./assets/icons/headphones.svg";
import heartFill from "./assets/icons/heart-fill.svg";
import heart from "./assets/icons/heart.svg";
import home from "./assets/icons/home.svg";
import lyrics from "./assets/icons/lyrics.svg";
import logoBars from "./assets/icons/logo-bars.svg";
import maximize from "./assets/icons/maximize.svg";
import minimize from "./assets/icons/minimize.svg";
import moon from "./assets/icons/moon.svg";
import more from "./assets/icons/more.svg";
import next from "./assets/icons/next.svg";
import pause from "./assets/icons/pause.svg";
import play from "./assets/icons/play.svg";
import plus from "./assets/icons/plus.svg";
import prev from "./assets/icons/prev.svg";
import queue from "./assets/icons/queue.svg";
import repeat from "./assets/icons/repeat.svg";
import restore from "./assets/icons/restore.svg";
import search from "./assets/icons/search.svg";
import share from "./assets/icons/share.svg";
import shuffle from "./assets/icons/shuffle.svg";
import sort from "./assets/icons/sort.svg";
import sun from "./assets/icons/sun.svg";
import timer from "./assets/icons/timer.svg";
import trash from "./assets/icons/trash.svg";
import volume from "./assets/icons/volume.svg";

import artAmber from "./assets/art/amber.svg";
import artDusk from "./assets/art/dusk.svg";
import artLime from "./assets/art/lime.svg";
import artMist from "./assets/art/mist.svg";
import artNeon from "./assets/art/neon.svg";
import artNight from "./assets/art/night.svg";
import artRose from "./assets/art/rose.svg";
import artTide from "./assets/art/tide.svg";

export const ICONS = {
  "arrow-right": arrowRight,
  check,
  "chev-down": chevDown,
  "chev-left": chevLeft,
  "chev-right": chevRight,
  close,
  disc,
  drag,
  headphones,
  "heart-fill": heartFill,
  heart,
  home,
  lyrics,
  "logo-bars": logoBars,
  maximize,
  minimize,
  moon,
  more,
  next,
  pause,
  play,
  plus,
  prev,
  queue,
  repeat,
  restore,
  search,
  share,
  shuffle,
  sort,
  sun,
  timer,
  trash,
  volume,
} as const satisfies Record<string, ImageAsset>;

export type IconName = keyof typeof ICONS;

export const ART: Record<ArtId, ImageAsset> = {
  amber: artAmber,
  dusk: artDusk,
  lime: artLime,
  mist: artMist,
  neon: artNeon,
  night: artNight,
  rose: artRose,
  tide: artTide,
};
