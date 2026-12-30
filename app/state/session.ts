/* ==========================================================================
   拾音 SHIYIN · 会话与启动流程
   令牌保存在内存 + NSH Storage（勾选「记住我」时跨启动保留），
   请求通过 Authorization: Bearer 鉴权；启动时先校验会话，断网则回退到上次用户缓存。
   ========================================================================== */
import { signal } from "nsh";
import { loginApi, logoutApi, fetchSession, updateMe } from "../api/auth";
import {
  ApiError,
  defaultServerBase,
  normalizeServerBase,
  serverBase,
  sessionToken,
  setUnauthorizedHandler,
} from "../api/client";
import type { ApiUser, ProfilePatch } from "../api/types";
import { getItem, isRecord, parseJSON, removeItem, setItem, writeJSON } from "../lib/storage";
import { resetNav } from "../nav";
import { applyThemePreference, parseThemePreference, THEME_KEY } from "../theme";
import { resetCatalog } from "./catalog";
import {
  initPlayerActions,
  initPlayerFromStorage,
  loadStarred,
  resetPlayerOnLogout,
} from "./player";
import { initRecentSearches, showToast } from "./ui";
import { initSidebarFromStorage } from "./sidebar";

const TOKEN_KEY = "shiyin-token";
const SERVER_KEY = "shiyin-server";
const LAST_USER_KEY = "shiyin-last-user";

export const user = signal<ApiUser | null>(null);
export const authReady = signal(false);
export const authBusy = signal(false);
export const offlineMode = signal(false);

export function isAdmin(): boolean {
  return user()?.role === "admin";
}

function handleUnauthorized(): void {
  if (!sessionToken() && !user()) return;
  const hadUser = user() !== null;
  sessionToken.set(null);
  removeItem(TOKEN_KEY);
  removeItem(LAST_USER_KEY);
  user.set(null);
  offlineMode.set(false);
  resetNav();
  resetCatalog();
  resetPlayerOnLogout();
  if (hadUser && authReady()) showToast("登录已失效，请重新登录");
}

/** 规范化并应用服务器地址，保存到本机（与默认值相同时清除记录） */
export function applyServerInput(input: string): string {
  const normalized = normalizeServerBase(input);
  serverBase.set(normalized);
  if (normalized === defaultServerBase()) removeItem(SERVER_KEY);
  else setItem(SERVER_KEY, normalized);
  return normalized;
}

/** 应用启动：读取本地设置与缓存，校验会话 */
export async function bootstrapApp(): Promise<void> {
  setUnauthorizedHandler(handleUnauthorized);
  const [tokenRaw, serverRaw, themeRaw, lastUserRaw] = await Promise.all([
    getItem(TOKEN_KEY),
    getItem(SERVER_KEY),
    getItem(THEME_KEY),
    getItem(LAST_USER_KEY),
  ]);

  // 与 theme / token 一样按原始字符串保存（applyServerInput 用 setItem 写入），不要 parseJSON
  if (typeof serverRaw === "string" && serverRaw.length > 0) {
    serverBase.set(normalizeServerBase(serverRaw));
  }
  applyThemePreference(parseThemePreference(themeRaw));

  await Promise.all([initPlayerFromStorage(), initRecentSearches(), initSidebarFromStorage()]);
  initPlayerActions();

  const token = tokenRaw && tokenRaw.length > 0 ? tokenRaw : null;
  if (token) {
    sessionToken.set(token);
    try {
      const restored = await fetchSession();
      user.set(restored);
      offlineMode.set(false);
      writeJSON(LAST_USER_KEY, restored);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        sessionToken.set(null);
        removeItem(TOKEN_KEY);
      } else {
        const cached = parseJSON(lastUserRaw);
        if (isRecord(cached) && typeof cached.id === "number") {
          user.set(cached as unknown as ApiUser);
          offlineMode.set(true);
        }
      }
    }
  }

  authReady.set(true);
  if (user() && !offlineMode()) {
    void loadStarred();
  }
}

export async function login(username: string, password: string, remember: boolean): Promise<void> {
  authBusy.set(true);
  try {
    const result = await loginApi(username, password, remember);
    const token = result.token ?? null;
    if (!token) {
      // 旧版服务端不认识 X-Session-Token，只返回 { user } 而不返回令牌；
      // 原生端没有 Cookie，后续请求必然 401。直接报错，避免登录后立刻被踢回登录页。
      throw new ApiError(502, "native_auth_unsupported", "服务端未返回登录令牌，请更新并重启后端服务");
    }
    sessionToken.set(token);
    if (remember) setItem(TOKEN_KEY, token);
    else removeItem(TOKEN_KEY);
    offlineMode.set(false);
    user.set(result.user);
    writeJSON(LAST_USER_KEY, result.user);
    resetNav();
    void loadStarred();
  } finally {
    authBusy.set(false);
  }
}

/** 退出登录：无论请求是否成功都清除本地会话 */
export async function logout(): Promise<void> {
  try {
    await logoutApi();
  } finally {
    sessionToken.set(null);
    removeItem(TOKEN_KEY);
    user.set(null);
    offlineMode.set(false);
    removeItem(LAST_USER_KEY);
    resetNav();
    resetCatalog();
    resetPlayerOnLogout();
  }
}

export async function updateProfile(patch: ProfilePatch): Promise<void> {
  const updated = await updateMe(patch);
  offlineMode.set(false);
  user.set(updated);
  writeJSON(LAST_USER_KEY, updated);
}
