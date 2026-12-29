import type { InputRef } from "nsh";
import { platform, safeArea, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { ApiError, serverBase } from "../api/client";
import {
  authInputStyle,
  authCardStyle,
  errorTextStyle,
  eyebrowStyle,
  Field,
} from "../components/forms";
import { Icon } from "../components/Icon";
import { PrimaryButton } from "../components/ui";
import { applyServerInput, authBusy, login } from "../state/session";
import { FONT_SERIF, t } from "../theme";

/** 登录页：账号密码 + 记住我 + 服务器地址（原生端默认 http://127.0.0.1:8787） */
export function LoginScreen() {
  const username = signal("");
  const password = signal("");
  const remember = signal(false);
  const error = signal("");
  const serverInput = signal(serverBase());
  const passwordRef = signal<InputRef | undefined>(undefined);

  const submit = async (): Promise<void> => {
    if (authBusy()) return;
    const name = username().trim();
    if (!name || !password()) {
      error.set("请输入用户名和密码");
      return;
    }
    error.set("");
    applyServerInput(serverInput());
    try {
      await login(name, password(), remember());
    } catch (e) {
      error.set(e instanceof ApiError ? e.message : "无法连接服务器，请稍后重试");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
      <Scroll
        style={{ flex: 1 }}
        contentStyle={{
          flexGrow: 1,
          paddingHorizontal: 22,
          paddingTop: Math.max(safeArea().top, 10),
          paddingBottom: Math.max(safeArea().bottom, 26),
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={{ alignItems: "center", paddingTop: 38 }}>
          <View
            style={{
              width: 84,
              height: 84,
              borderRadius: 26,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: t().accent,
              boxShadow: t().logoXlShadow,
            }}
          >
            <Icon name="logo-bars" size={56} color={t().accentInk} />
          </View>
          <Text
            style={{
              marginTop: 20,
              paddingLeft: 6,
              fontFamily: FONT_SERIF,
              fontWeight: 900,
              fontSize: 34,
              letterSpacing: 6,
              lineHeight: 38,
              color: t().text,
            }}
          >
            拾音
          </Text>
          <Text
            style={{
              marginTop: 10,
              paddingLeft: 4,
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: 4,
              lineHeight: 13,
              color: t().accent,
            }}
          >
            SHIYIN
          </Text>
          <Text
            style={{
              marginTop: 18,
              fontFamily: FONT_SERIF,
              fontSize: 13.5,
              letterSpacing: 1.6,
              lineHeight: 20,
              color: t().text2,
            }}
          >
            把喜欢的声音，捡回来。
          </Text>
        </View>

        <View style={[authCardStyle(), { marginTop: 28 }]}>
          <View>
            <Text style={eyebrowStyle(true)}>WELCOME BACK</Text>
            <Text
              style={{
                marginTop: 5,
                fontFamily: FONT_SERIF,
                fontWeight: 800,
                fontSize: 24,
                letterSpacing: 0.72,
                lineHeight: 30,
                color: t().text,
              }}
            >
              登录
            </Text>
            <Text
              style={{
                marginTop: 6,
                fontSize: 12.5,
                letterSpacing: 0.25,
                lineHeight: 19,
                color: t().text3,
              }}
            >
              使用你的拾音账号继续收听。
            </Text>
          </View>

          <Field label="用户名">
            <Input
              testID="login-username"
              value={username()}
              onChange={({ value }) => {
                username.set(value);
                if (error()) error.set("");
              }}
              placeholder="请输入用户名"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              returnKeyType="next"
              onSubmit={() => passwordRef()?.focus()}
              style={authInputStyle()}
            />
          </Field>

          <Field label="密码">
            <Input
              testID="login-password"
              ref={passwordRef}
              value={password()}
              onChange={({ value }) => {
                password.set(value);
                if (error()) error.set("");
              }}
              masked
              placeholder="请输入密码"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              returnKeyType="go"
              onSubmit={() => {
                void submit();
              }}
              style={authInputStyle()}
            />
          </Field>

          <View
            testID="login-remember"
            role="checkbox"
            accessibilityLabel="记住我"
            accessibilityState={{ checked: remember() }}
            onPress={() => remember.set(!remember())}
            style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start" }}
          >
            <View
              style={{
                width: 16,
                height: 16,
                borderRadius: 4,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: remember() ? t().accent : "transparent",
                borderWidth: 1.5,
                borderColor: remember() ? t().accent : t().text4,
              }}
            >
              <If when={remember()}>
                <Icon name="check" size={11} color={t().accentInk} />
              </If>
            </View>
            <Text style={{ fontSize: 12.5, fontWeight: 500, letterSpacing: 0.25, color: t().text2 }}>
              记住我
            </Text>
          </View>

          <Field
            label="服务器地址"
            hint={
              platform.os === "web"
                ? "网页版留空即与当前站点同源；也可填写后端地址（需服务端 CORS 放行）。"
                : "留空使用默认地址 http://127.0.0.1:8787。"
            }
          >
            <Input
              testID="login-server"
              value={serverInput()}
              onChange={({ value }) => serverInput.set(value)}
              placeholder={platform.os === "web" ? "留空使用当前站点" : "http://127.0.0.1:8787"}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="done"
              onSubmit={() => {
                void submit();
              }}
              style={authInputStyle()}
            />
          </Field>

          <If when={error()}>
            <Text testID="login-error" role="alert" style={errorTextStyle()}>
              {error()}
            </Text>
          </If>

          <PrimaryButton
            testID="login-submit"
            label={authBusy() ? "登录中…" : "登录"}
            disabled={authBusy()}
            onPress={() => {
              void submit();
            }}
            style={{ width: "100%", height: 46, marginTop: 2 }}
          />
        </View>

        <Text
          style={{
            marginTop: "auto",
            paddingTop: 22,
            textAlign: "center",
            fontSize: 10,
            fontWeight: 600,
            letterSpacing: 2.4,
            lineHeight: 18,
            color: t().text4,
          }}
        >
          SHIYIN · 本地优先的音乐播放器
        </Text>
      </Scroll>
    </View>
  );
}
