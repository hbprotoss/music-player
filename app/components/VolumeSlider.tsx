import type { ViewStyle } from "nsh";
import { signal, View } from "nsh";
import { setVolume, volume } from "../state/player";
import { t } from "../theme";

/** 音量滑块：支持点击与连续拖动，样式由外部通过 style 决定宽度与高度 */
export function VolumeSlider(props: { testID?: string; style?: ViewStyle }) {
  const width = signal(0);
  const percent = (): number => Math.round(volume() * 100);

  const setFromX = (x: number): void => {
    const w = width();
    if (!(w > 0)) return;
    setVolume(Math.min(1, Math.max(0, x / w)));
  };

  return (
    <View
      testID={props.testID}
      role="adjustable"
      accessibilityLabel="音量"
      accessibilityValue={{ min: 0, max: 100, now: percent(), text: `${percent()}%` }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        setFromX(e.locationX);
        // 返回 true 阻止外层原生手势接管，保证按住后能连续拖动
        return true;
      }}
      onResponderMove={(e) => setFromX(e.locationX)}
      onResponderTerminationRequest={() => false}
      onPressDown={(e) => setFromX(e.position.x)}
      onPress={(e) => setFromX(e.position.x)}
      style={[{ height: 14, justifyContent: "center" }, props.style]}
    >
      <View
        style={{
          pointerEvents: "none",
          height: 3,
          borderRadius: 99,
          backgroundColor: t().isLight ? "rgba(21, 33, 30, 0.14)" : "rgba(245, 239, 228, 0.16)",
          overflow: "hidden",
        }}
      >
        <View style={{ height: "100%", width: `${percent()}%`, borderRadius: 99, backgroundColor: t().text }} />
      </View>
      <View
        style={{
          pointerEvents: "none",
          position: "absolute",
          top: "50%",
          left: `${percent()}%`,
          width: 11,
          height: 11,
          marginTop: -5.5,
          marginLeft: -5.5,
          borderRadius: 5.5,
          backgroundColor: t().text,
          boxShadow: "0 1px 4px rgba(0, 0, 0, 0.4)",
        }}
      />
    </View>
  );
}
