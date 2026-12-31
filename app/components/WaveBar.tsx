import type { LayoutAnimationAnimation, SharedResize, ViewStyle } from "nsh";
import { signal, View } from "nsh";
import { t } from "../theme";

/** 由 seed 决定的伪随机波形高度（与设计稿生成算法一致，同一首歌始终同一条波形） */
export function buildWaveHeights(bars: number, seed: number): number[] {
  const n = Math.max(1, Math.floor(bars));
  const list: number[] = [];
  for (let i = 0; i < n; i++) {
    const progress = n > 1 ? i / (n - 1) : 0;
    const env = 0.62 + 0.38 * Math.sin(progress * Math.PI);
    const r1 = Math.abs(Math.sin((i + 1) * 12.9898 * seed + seed * 1.7) * 43758.5453) % 1;
    const r2 = Math.abs(Math.sin((i + 1) * 4.1414 + seed * 3.3) * 15731.743) % 1;
    const h = Math.round(16 + env * (18 + r1 * 46 + r2 * 22));
    list.push(Math.min(96, h));
  }
  return list;
}

function clampProgress(progress: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
}

export function waveCurIndex(progress: number, bars: number): number {
  return Math.min(bars - 1, Math.floor(clampProgress(progress) * bars));
}

/** 第 index 根波形条被进度覆盖的比例（0–1）：当前条按小数部分连续填充，拖动时不再按整根跳变 */
export function waveBarFill(progress: number, bars: number, index: number): number {
  const n = Math.max(1, Math.floor(bars));
  const pos = clampProgress(progress) * n;
  return Math.min(1, Math.max(0, pos - index));
}

export function WaveBar(props: {
  progress: number;
  bars?: number;
  seed?: number;
  interactive?: boolean;
  slim?: boolean;
  label?: string;
  onSeek?: (ratio: number) => void;
  testID?: string;
  style?: ViewStyle;
  sharedElement?: string;
  sharedTransition?: LayoutAnimationAnimation | null;
  sharedResize?: SharedResize;
}) {
  const width = signal(0);
  const barCount = (): number => props.bars ?? 48;
  const baseline = (): number => props.seed ?? 1;
  const interactive = (): boolean => props.interactive !== false;
  const heights = (): number[] => buildWaveHeights(barCount(), baseline());
  const curIndex = (): number => waveCurIndex(props.progress, barCount());
  const percent = (): number => Math.round(clampProgress(props.progress) * 100);

  const seekAt = (x: number): void => {
    const w = width();
    if (!(w > 0)) return;
    const ratio = Math.min(1, Math.max(0, x / w));
    props.onSeek?.(ratio);
  };

  const barFill = (i: number): number => waveBarFill(props.progress, barCount(), i);

  return (
    <View
      testID={props.testID}
      sharedElement={props.sharedElement}
      sharedTransition={props.sharedTransition}
      sharedResize={props.sharedResize}
      role="adjustable"
      accessibilityLabel={props.label ?? "播放进度"}
      accessibilityValue={{ min: 0, max: 100, now: percent(), text: `${percent()}%` }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      onStartShouldSetResponder={() => interactive()}
      onResponderGrant={(e) => {
        if (!interactive()) return false;
        seekAt(e.locationX);
        // 返回 true 阻止外层 Scroll 等原生手势接管，保证按住后能连续拖动
        return true;
      }}
      onResponderMove={(e) => {
        if (interactive()) seekAt(e.locationX);
      }}
      onResponderTerminationRequest={() => false}
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: props.slim ? 1.8 : 2,
          width: "100%",
          height: props.slim ? 22 : 34,
        },
        props.style,
      ]}
    >
      <Each of={heights()} key="index">
        {(h, i) => (
          <View
            style={{
              flex: 1,
              minWidth: 1.5,
              height: `${h()}%`,
              borderRadius: 999,
              backgroundColor: props.slim ? t().waveOffSlim : t().waveOff,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            <View
              style={{
                width: `${barFill(i()) * 100}%`,
                height: "100%",
                borderRadius: 999,
                backgroundColor: i() === curIndex() ? t().text : t().accent,
              }}
            />
          </View>
        )}
      </Each>
    </View>
  );
}
