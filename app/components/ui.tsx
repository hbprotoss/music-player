/* ==========================================================================
   拾音 SHIYIN · 通用小部件与共享样式
   ========================================================================== */
import type { JSX, StyleProp, TextStyle, ViewStyle } from "nsh";
import { Text, View } from "nsh";
import { isDesktop } from "../state/layout";
import { EASE, FONT_SERIF, t } from "../theme";
import { Icon, type IconName } from "./Icon";

/* ---------- 图标按钮 ---------- */
export type IconButtonVariant = "plain" | "round36" | "round40" | "round44" | "round50";

function iconButtonStyle(variant: IconButtonVariant, active: boolean, tone: "text" | "accent"): ViewStyle {
  const p = t();
  const size = variant === "round36" ? 36 : variant === "round40" ? 40 : variant === "round44" ? 44 : variant === "round50" ? 50 : 40;
  const base: ViewStyle = {
    width: size,
    height: size,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
  };
  if (variant === "round36") {
    base.backgroundColor = active ? p.accentSoft : p.surface;
  } else if (variant !== "plain") {
    base.backgroundColor = active ? p.accentSoft : variant === "round40" ? p.surface : p.surfaceStrong;
    base.borderWidth = 1;
    base.borderColor = active ? p.accentBorderSoft : variant === "round40" ? p.line : p.line2;
  }
  if (tone === "accent" && !active && variant === "plain") base.backgroundColor = p.accentSoft;
  return base;
}

export function IconButton(props: {
  icon: IconName;
  onPress: () => void;
  label: string;
  variant?: IconButtonVariant;
  iconSize?: number;
  active?: boolean;
  tone?: "text" | "accent";
  testID?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: Boolean(props.disabled), pressed: Boolean(props.active) }}
      disabled={props.disabled}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.6 }}
      style={[iconButtonStyle(props.variant ?? "plain", Boolean(props.active), props.tone ?? "text"), props.style]}
    >
      <Icon
        name={props.icon}
        size={props.iconSize ?? 20}
        color={props.active || props.tone === "accent" ? t().accent : t().text}
      />
    </View>
  );
}

/* ---------- 胶囊 ---------- */
function chipStyle(active: boolean, solid: boolean): ViewStyle {
  const p = t();
  const base: ViewStyle = {
    height: 32,
    paddingHorizontal: 14,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
  };
  if (active && solid) {
    base.backgroundColor = p.text;
    base.borderColor = p.text;
  } else if (active) {
    base.backgroundColor = p.accentSoft;
    base.borderColor = p.accentBorder;
  } else {
    base.backgroundColor = p.chipBg;
    base.borderColor = p.line;
  }
  return base;
}

export function Chip(props: {
  label: string;
  active?: boolean;
  solid?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const color = (): string => {
    const p = t();
    if (props.active && props.solid) return p.bg1;
    if (props.active) return p.accent;
    return p.text2;
  };
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: Boolean(props.active) }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.65 }}
      style={chipStyle(Boolean(props.active), Boolean(props.solid))}
    >
      <Text
        style={{
          fontSize: 12.5,
          fontWeight: props.active ? (props.solid ? 700 : 600) : 500,
          letterSpacing: 0.25,
          color: color(),
          lineHeight: 17,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/* ---------- 主按钮 ---------- */
export function primaryButtonStyle(large = false): ViewStyle {
  const p = t();
  return {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: large ? 50 : 46,
    paddingHorizontal: large ? 18 : 26,
    borderRadius: 999,
    flexShrink: 0,
    backgroundColor: p.accent,
    boxShadow: p.btnShadow,
  };
}

export function PrimaryButton(props: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  iconSize?: number;
  disabled?: boolean;
  large?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: Boolean(props.disabled) }}
      disabled={props.disabled}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.85, scale: 0.98 }}
      style={[primaryButtonStyle(Boolean(props.large)), props.disabled && { opacity: 0.6 }, props.style]}
    >
      {props.icon ? <Icon name={props.icon} size={props.iconSize ?? 16} color={t().accentInk} /> : null}
      <Text
        style={{
          fontSize: props.large ? 15 : 14.5,
          fontWeight: 700,
          letterSpacing: 0.6,
          color: t().accentInk,
          lineHeight: props.large ? 20 : 19,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/* ---------- 区块标题 ---------- */
export function SectionTitle(props: { title: string; en?: string; small?: boolean }) {
  const titleSize = (): number => (props.small ? 16 : isDesktop() ? 21 : 19);
  const enSize = (): number => (props.small ? 13.5 : isDesktop() ? 16 : 15);
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flexShrink: 1 }}>
      <Text
        style={{ numberOfLines: 1,
          fontFamily: FONT_SERIF,
          fontWeight: 700,
          fontSize: titleSize(),
          letterSpacing: props.small ? 0.48 : 0.57,
          color: t().text,
          lineHeight: Math.round(titleSize() * 1.37),
          flexShrink: 1,
        }}
      >
        {props.title}
      </Text>
      {props.en ? (
        <Text
          style={{
            fontFamily: FONT_SERIF,
            fontStyle: "italic",
            fontWeight: 400,
            fontSize: enSize(),
            letterSpacing: 0.15,
            color: t().text3,
            lineHeight: Math.round(enSize() * 1.4),
          }}
        >
          {props.en}
        </Text>
      ) : null}
    </View>
  );
}

export function SecHead(props: { children?: JSX.Element; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }, props.style]}>
      {props.children}
    </View>
  );
}

/* ---------- 空状态 / 错误状态 ---------- */
export function EmptyState(props: {
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: IconName;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 28,
        paddingVertical: 40,
      }}
    >
      {props.icon ? (
        <View style={{ marginBottom: 14 }}>
          <Icon name={props.icon} size={34} color={t().text4} />
        </View>
      ) : null}
      <Text
        style={{
          fontFamily: FONT_SERIF,
          fontWeight: 700,
          fontSize: 18,
          letterSpacing: 0.54,
          color: t().text,
          textAlign: "center",
          lineHeight: 25,
        }}
      >
        {props.title}
      </Text>
      {props.message ? (
        <Text
          style={{
            marginTop: 8,
            fontSize: 12.5,
            lineHeight: 21,
            color: t().text3,
            textAlign: "center",
          }}
        >
          {props.message}
        </Text>
      ) : null}
      {props.actionLabel && props.onAction ? (
        <View style={{ marginTop: 20 }}>
          <PrimaryButton label={props.actionLabel} onPress={props.onAction} style={{ height: 44, paddingHorizontal: 24 }} />
        </View>
      ) : null}
    </View>
  );
}

/* ---------- 小号圆形头像（策划者首字） ---------- */
export function MiniAvatar(props: { text: string; size?: number }) {
  const size = props.size ?? 22;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundImage: "linear-gradient(140deg, #FFB23E 0%, #FF6B3D 55%, #B63E8E 100%)",
        flexShrink: 0,
      }}
    >
      <Text
        style={{
          fontFamily: FONT_SERIF,
          fontWeight: 700,
          fontSize: size <= 22 ? 11 : 14,
          lineHeight: size <= 22 ? 14 : 18,
          color: t().avatarText,
        }}
      >
        {props.text}
      </Text>
    </View>
  );
}

/* ---------- 胶片质感：提示文字 ---------- */
export const emptyNoteStyle = (): TextStyle => ({
  paddingVertical: 18,
  paddingHorizontal: 4,
  textAlign: "center",
  fontSize: 12.5,
  color: t().text3,
  lineHeight: 18,
});

export const smoothEase = EASE;
