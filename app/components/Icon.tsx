import { Image } from "nsh";
import { ICONS, type IconName } from "../assets";
import { t } from "../theme";

/** 线性 / 填充图标：SVG 资源经 tintColor 着色 */
export function Icon(props: { name: IconName; size?: number; color?: string }) {
  return (
    <Image
      src={ICONS[props.name]}
      style={{
        width: props.size ?? 20,
        height: props.size ?? 20,
        tintColor: props.color ?? t().text,
        flexShrink: 0,
      }}
    />
  );
}

export type { IconName };
