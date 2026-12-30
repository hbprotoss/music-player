import type { ImageStyle, JSX, LayoutAnimationAnimation, SharedResize, StyleProp, ViewStyle } from "nsh";
import { Image, signal, View } from "nsh";
import { coverUrl } from "../api/client";
import { ART } from "../assets";
import type { ArtId } from "../lib/avatars";
import { t } from "../theme";

/** 内置预设封面（本地 SVG 资源） */
export function Art(props: { art?: ArtId | null; style?: StyleProp<ImageStyle> }) {
  return <Image src={ART[props.art ?? "night"]} style={[{ width: "100%", height: "100%" }, props.style]} />;
}

/** 方形封面：远程封面加载失败或没有封面时回退到预设封面 */
export function Cover(props: {
  coverArt?: string | null;
  src?: string | null;
  art?: ArtId | null;
  size?: number;
  radius?: number;
  fluid?: boolean;
  children?: JSX.Element;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  testID?: string;
  sharedElement?: string;
  sharedTransition?: LayoutAnimationAnimation | null;
  sharedResize?: SharedResize;
}) {
  const failedUrl = signal("");

  const requestedSize = (): number => {
    if (props.fluid) return 512;
    const size = props.size ?? 48;
    return Math.min(1024, Math.max(64, Math.round(size * 2)));
  };
  const url = (): string =>
    props.src || (props.coverArt ? coverUrl(props.coverArt, requestedSize()) : "");

  const box = (): ViewStyle => {
    if (props.fluid) {
      return { width: "100%", aspectRatio: 1, borderRadius: props.radius ?? 20 };
    }
    const size = props.size ?? 48;
    return { width: size, height: size, borderRadius: props.radius ?? 14 };
  };

  return (
    <View
      testID={props.testID}
      sharedElement={props.sharedElement}
      sharedTransition={props.sharedTransition}
      sharedResize={props.sharedResize}
      style={[
        {
          position: "relative",
          overflow: "hidden",
          backgroundColor: t().coverBg,
          flexShrink: 0,
        },
        box(),
        props.style,
      ]}
    >
      <If when={!!url() && failedUrl() !== url()} else={<Art art={props.art} />}>
        {() => (
          <Image
            src={url()}
            onError={() => failedUrl.set(url())}
            style={[{ width: "100%", height: "100%", objectFit: "cover" }, props.imageStyle]}
          />
        )}
      </If>
      {props.children}
    </View>
  );
}
