/* ==========================================================================
   拾音 SHIYIN · 表单样式与部件（登录 / 资料页共用）
   ========================================================================== */
import type { InputStyle, JSX, TextStyle, ViewStyle } from "nsh";
import { Text, View } from "nsh";
import { t } from "../theme";

export function authInputStyle(): InputStyle {
  const p = t();
  return {
    width: "100%",
    height: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: p.line2,
    backgroundColor: p.bg1,
    color: p.text,
    fontSize: 14.5,
    fontWeight: 500,
    letterSpacing: 0.29,
    placeholderColor: p.text3,
    caretColor: p.accent,
    selectionColor: p.accent,
  };
}

export function Field(props: { label: string; hint?: string; children?: JSX.Element }) {
  return (
    <View style={{ gap: 7 }}>
      <Text style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.36, lineHeight: 16, color: t().text2 }}>
        {props.label}
      </Text>
      {props.children}
      {props.hint ? (
        <Text style={{ fontSize: 11.5, lineHeight: 18, letterSpacing: 0.1, color: t().text3 }}>
          {props.hint}
        </Text>
      ) : null}
    </View>
  );
}

export function authCardStyle(): ViewStyle {
  const p = t();
  return {
    flexShrink: 0,
    gap: 14,
    marginTop: 16,
    paddingVertical: 20,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: p.bg2,
    borderWidth: 1,
    borderColor: p.line2,
    boxShadow: p.authCardShadow,
  };
}

export function errorTextStyle(): TextStyle {
  const p = t();
  return {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: p.dangerSoft,
    borderWidth: 1,
    borderColor: p.dangerLine,
    fontSize: 12.5,
    fontWeight: 500,
    lineHeight: 19,
    letterSpacing: 0.13,
    color: p.danger,
  };
}

export function dangerButtonStyle(): ViewStyle {
  const p = t();
  return {
    height: 46,
    borderRadius: 999,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: p.dangerSoft,
    borderWidth: 1,
    borderColor: p.dangerLine,
  };
}

export function eyebrowStyle(accent = false): TextStyle {
  const p = t();
  return {
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: 1.7,
    lineHeight: 14,
    color: accent ? p.accent : p.text3,
  };
}

export function metaTagStyle(accent: boolean): ViewStyle {
  const p = t();
  return {
    height: 20,
    paddingHorizontal: 8,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: accent ? p.accentSoft : p.bg3,
    borderWidth: 1,
    borderColor: accent ? p.accentBorderSoft : p.line2,
  };
}
