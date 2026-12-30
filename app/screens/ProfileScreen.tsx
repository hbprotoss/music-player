import type { TextStyle, ViewStyle } from "nsh";
import { safeArea, Scroll, signal, Text, View } from "nsh";
import { Input, NavPage } from "nsh/base";
import { ApiError } from "../api/client";
import { Cover } from "../components/Cover";
import {
  authCardStyle,
  authInputStyle,
  dangerButtonStyle,
  errorTextStyle,
  eyebrowStyle,
  Field,
  metaTagStyle,
} from "../components/forms";
import { Icon, type IconName } from "../components/Icon";
import { IconButton, PrimaryButton } from "../components/ui";
import { AVATAR_PRESETS, DEFAULT_ART_ID, isAvatarId, type ArtId } from "../lib/avatars";
import { back } from "../nav";
import { isDesktop, isWideMobile, topPadding } from "../state/layout";
import { isAdmin, logout, updateProfile, user } from "../state/session";
import { showToast } from "../state/ui";
import { FONT_SERIF, setThemePreference, t, themePref, type ThemePreference } from "../theme";

const THEME_OPTIONS: { id: ThemePreference; label: string; hint: string; icon: IconName }[] = [
  { id: "system", label: "跟随系统", hint: "随设备深浅色自动切换", icon: "disc" },
  { id: "light", label: "浅色", hint: "晨雾 · 明亮通透", icon: "sun" },
  { id: "dark", label: "深色", hint: "夜幕 · 沉浸暗调", icon: "moon" },
];

function CardHead(props: { eyebrow?: string; title: string }) {
  return (
    <View style={{ marginBottom: 2 }}>
      {props.eyebrow ? <Text style={eyebrowStyle(true)}>{props.eyebrow}</Text> : null}
      <Text
        style={{
          marginTop: props.eyebrow ? 5 : 0,
          fontFamily: FONT_SERIF,
          fontWeight: 800,
          fontSize: 24,
          letterSpacing: 0.72,
          lineHeight: 30,
          color: t().text,
        }}
      >
        {props.title}
      </Text>
    </View>
  );
}

function MetaTag(props: { label: string; accent?: boolean }) {
  return (
    <View style={metaTagStyle(Boolean(props.accent))}>
      <Text
        style={{
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: 0.6,
          lineHeight: 13,
          color: props.accent ? t().accent : t().text2,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

function infoRowStyle(first: boolean, last: boolean): ViewStyle {
  return {
    paddingTop: first ? 0 : 10,
    paddingBottom: last ? 0 : 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderTopWidth: first ? 0 : 1,
    borderTopColor: t().line,
  };
}

function rowKey(): TextStyle {
  return {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: 0.36,
    lineHeight: 16,
    color: t().text3,
  };
}

function rowVal(): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  };
}

function rowValText(): TextStyle {
  return {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: 600,
    lineHeight: 19,
    color: t().text,
    textAlign: "right",
  };
}

function themeOptStyle(active: boolean): ViewStyle {
  const p = t();
  return {
    flexShrink: 0,
    paddingTop: 12,
    paddingBottom: 10,
    paddingLeft: 6,
    paddingRight: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: active ? p.accent : p.line,
    backgroundColor: active
      ? p.accentSoft
      : p.isLight
        ? "rgba(255, 255, 255, 0.72)"
        : "rgba(245, 239, 228, 0.04)",
    alignItems: "center",
    gap: 5,
  };
}

function themeIconStyle(active: boolean): ViewStyle {
  const p = t();
  return {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: active
      ? p.accent
      : p.isLight
        ? "rgba(21, 33, 30, 0.06)"
        : "rgba(245, 239, 228, 0.07)",
  };
}

function avatarOptStyle(active: boolean): ViewStyle {
  const p = t();
  return {
    position: "relative",
    width: "100%",
    aspectRatio: 1,
    padding: 3,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: active ? p.accent : "transparent",
    boxShadow: active ? `0 0 0 3px ${p.accentSoft}` : undefined,
  };
}

/** 账号资料页：账号信息 / 外观主题 / 个人资料 / 退出登录 */
export function ProfileScreen() {
  const initialAvatar = user()?.avatar;
  const displayName = signal(user()?.displayName ?? "");
  const selectedAvatar = signal<ArtId>(isAvatarId(initialAvatar) ? initialAvatar : DEFAULT_ART_ID);
  const saving = signal(false);
  const loggingOut = signal(false);
  const error = signal("");

  const roleLabel = (): string => (user()?.role === "admin" ? "管理员" : "成员");
  const bound = (): boolean => Boolean(user()?.hasNavidromeBinding);

  const onSave = async (): Promise<void> => {
    if (saving()) return;
    error.set("");
    const name = displayName().trim();
    if (name.length < 1) {
      error.set("显示名不能为空");
      return;
    }
    if (name.length > 40) {
      error.set("显示名不能超过 40 个字符");
      return;
    }
    saving.set(true);
    try {
      await updateProfile({ displayName: name, avatar: selectedAvatar() });
      displayName.set(name);
      showToast("已保存");
    } catch (err) {
      error.set(err instanceof ApiError ? err.message : "无法连接服务器，请稍后重试");
    } finally {
      saving.set(false);
    }
  };

  const onLogout = async (): Promise<void> => {
    if (loggingOut()) return;
    loggingOut.set(true);
    error.set("");
    let failed = false;
    try {
      await logout();
    } catch {
      failed = true;
    } finally {
      loggingOut.set(false);
    }
    showToast(failed ? "退出请求失败，已清除本地登录状态" : "已退出登录");
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
        <Scroll
          style={{ flex: 1 }}
          scrollbar={false}
          contentStyle={{
            paddingHorizontal: isDesktop() ? 24 : isWideMobile() ? 32 : 22,
            paddingTop: topPadding(isDesktop() || isWideMobile() ? 30 : Math.max(safeArea().top, 10)),
            paddingBottom: isDesktop() || isWideMobile() ? 60 : Math.max(safeArea().bottom, 60),
            alignItems: isDesktop() || isWideMobile() ? "center" : undefined,
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={isDesktop() || isWideMobile() ? { width: "100%", maxWidth: 760 } : undefined}>
          <View style={{ paddingTop: isDesktop() || isWideMobile() ? 0 : 16, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <IconButton
              testID="profile-back"
              icon="chev-left"
              label="返回"
              variant="round40"
              iconSize={22}
              onPress={back}
            />
            <Text
              style={{
                fontFamily: FONT_SERIF,
                fontWeight: 800,
                fontSize: isDesktop() ? 28 : 23,
                letterSpacing: 0.69,
                lineHeight: isDesktop() ? 34 : 29,
                color: t().text,
              }}
            >
              账号资料
            </Text>
          </View>

          <View style={authCardStyle()}>
            <CardHead eyebrow="ACCOUNT" title="账号信息" />
            <View style={{ flexDirection: "column" }}>
              <View style={infoRowStyle(true, false)}>
                <Text style={rowKey()}>用户名</Text>
                <View style={rowVal()}>
                  <Text testID="profile-username" style={rowValText()}>
                    {user()?.username ?? "—"}
                  </Text>
                </View>
              </View>
              <View style={infoRowStyle(false, false)}>
                <Text style={rowKey()}>角色</Text>
                <View style={rowVal()}>
                  <MetaTag label={roleLabel()} accent={user()?.role === "admin"} />
                </View>
              </View>
              <View style={infoRowStyle(false, true)}>
                <Text style={rowKey()}>Navidrome</Text>
                <View style={rowVal()}>
                  <MetaTag label={bound() ? "已绑定" : "未绑定"} accent={bound()} />
                  <If when={bound() && !!user()?.navidromeUsername}>
                    <Text
                      style={{ numberOfLines: 1,
                        flexShrink: 1,
                        fontSize: 11.5,
                        fontWeight: 400,
                        lineHeight: 16,
                        color: t().text3,
                      }}
                    >
                      {user()?.navidromeUsername ?? ""}
                    </Text>
                  </If>
                </View>
              </View>
            </View>
          </View>

          <View style={authCardStyle()}>
            <CardHead eyebrow="APPEARANCE" title="外观主题" />
            <View
              role="radiogroup"
              accessibilityLabel="外观主题"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                columnGap: 8,
                rowGap: 8,
              }}
            >
              <Each of={THEME_OPTIONS} key={(opt) => opt.id}>
                {(opt) => (
                  <View
                    testID={`theme-${opt().id}`}
                    role="radio"
                    accessibilityLabel={opt().label}
                    accessibilityState={{ checked: themePref() === opt().id }}
                    onPress={() => setThemePreference(opt().id)}
                    activeStyle={{ opacity: 0.85, scale: 0.97 }}
                    style={themeOptStyle(themePref() === opt().id)}
                  >
                    <View style={themeIconStyle(themePref() === opt().id)}>
                      <Icon
                        name={opt().icon}
                        size={19}
                        color={themePref() === opt().id ? t().accentInk : t().text}
                      />
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: 700, lineHeight: 17, color: t().text }}>
                      {opt().label}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10.5,
                        lineHeight: 14,
                        color: t().text3,
                        textAlign: "center",
                      }}
                    >
                      {opt().hint}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
            <Text style={{ fontSize: 11.5, lineHeight: 18, letterSpacing: 0.12, color: t().text3 }}>
              选择会保存在本机，下次打开自动应用。
            </Text>
          </View>

          <If when={isAdmin()}>
            <View
              testID="profile-admin-hint"
              style={{
                marginTop: 16,
                paddingTop: 12,
                paddingBottom: 12,
                paddingLeft: 16,
                paddingRight: 16,
                borderRadius: 16,
                backgroundColor: t().bg2,
                borderWidth: 1,
                borderColor: t().line,
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
              }}
            >
              <View style={{ marginTop: 2 }}>
                <Icon name="headphones" size={16} color={t().text3} />
              </View>
              <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 19, color: t().text3 }}>
                账号管理功能仅在网页端开放，请在电脑浏览器打开管理后台（/admin/users）。
              </Text>
            </View>
          </If>

          <View style={authCardStyle()}>
            <CardHead title="个人资料" />

            <Field label="显示名" hint="1–40 个字符，将显示在首页问候语中。">
              <Input
                testID="profile-display-name"
                value={displayName()}
                onChange={({ value }) => {
                  displayName.set(value);
                  if (error()) error.set("");
                }}
                placeholder="1–40 个字符"
                maxLength={40}
                disabled={saving()}
                autoComplete="nickname"
                style={authInputStyle()}
              />
            </Field>

            <View style={{ gap: 7 }}>
              <Text style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.36, lineHeight: 16, color: t().text2 }}>
                头像
              </Text>
              <View
                role="group"
                accessibilityLabel="选择头像"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  columnGap: 10,
                  rowGap: 10,
                }}
              >
                <Each of={AVATAR_PRESETS} key={(preset) => preset.id}>
                  {(preset) => (
                    <View
                      testID={`avatar-${preset().id}`}
                      role="button"
                      accessibilityLabel={`选择头像：${preset().label}`}
                      accessibilityState={{ selected: selectedAvatar() === preset().id }}
                      disabled={saving()}
                      onPress={() => selectedAvatar.set(preset().id)}
                      activeStyle={{ opacity: 0.9, scale: 0.96 }}
                      style={avatarOptStyle(selectedAvatar() === preset().id)}
                    >
                      <Cover art={preset().id} fluid radius={12} />
                      <If when={selectedAvatar() === preset().id}>
                        <View
                          style={{
                            position: "absolute",
                            right: 5,
                            bottom: 5,
                            width: 19,
                            height: 19,
                            borderRadius: 9.5,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: t().accent,
                            boxShadow: "0 2px 6px rgba(0, 0, 0, 0.35)",
                          }}
                        >
                          <Icon name="check" size={11} color={t().accentInk} />
                        </View>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            </View>

            <If when={!!error()}>
              <Text testID="profile-error" role="alert" style={errorTextStyle()}>
                {error()}
              </Text>
            </If>

            <PrimaryButton
              testID="profile-save"
              label={saving() ? "保存中…" : "保存修改"}
              disabled={saving()}
              onPress={() => {
                void onSave();
              }}
              style={{ width: "100%", height: 46, marginTop: 2 }}
            />
          </View>

          <View
            testID="profile-logout"
            role="button"
            accessibilityLabel="退出登录"
            accessibilityState={{ disabled: loggingOut() }}
            disabled={loggingOut()}
            onPress={() => {
              void onLogout();
            }}
            activeStyle={{ opacity: 0.8, scale: 0.97 }}
            style={[dangerButtonStyle(), { marginTop: 16 }, loggingOut() && { opacity: 0.55 }]}
          >
            <Text style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0.26, lineHeight: 17, color: t().danger }}>
              {loggingOut() ? "退出中…" : "退出登录"}
            </Text>
          </View>
          </View>
        </Scroll>
      </View>
    </NavPage>
  );
}
