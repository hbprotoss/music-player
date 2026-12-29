import { apiFetch } from "./client";
import type { ApiUser, ProfilePatch } from "./types";

export interface LoginResult {
  user: ApiUser;
  token?: string;
}

/** 登录；带 X-Session-Token: 1 时后端同时返回会话令牌（原生端用它代替 Cookie） */
export async function loginApi(
  username: string,
  password: string,
  remember = false,
): Promise<LoginResult> {
  return apiFetch<LoginResult>("/api/auth/login", {
    method: "POST",
    headers: { "X-Session-Token": "1" },
    body: JSON.stringify({ username, password, remember }),
  });
}

export async function logoutApi(): Promise<void> {
  await apiFetch<void>("/api/auth/logout", { method: "POST" });
}

export async function fetchSession(): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>("/api/auth/session");
  return data.user;
}

export async function updateMe(patch: ProfilePatch): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>("/api/me", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  return data.user;
}
