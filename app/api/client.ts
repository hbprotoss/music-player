/* ==========================================================================
   拾音 SHIYIN · API 客户端（NSH fetch）
   原生端没有同源 Cookie：登录后保存令牌，之后的请求带 Authorization: Bearer，
   <Image> / AudioPlayer 无法设置请求头的地址改用 ?st= 查询参数。
   网页版默认同源（serverBase 为空字符串），也可在登录页填写后端地址（需 CORS）。
   ========================================================================== */
import { platform, signal } from "nsh";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** 是否为请求被主动取消（AbortController） */
export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; code?: unknown };
  return e.name === "AbortError" || e.code === "aborted";
}

export const WEB_DEFAULT_SERVER = "";
export const NATIVE_DEFAULT_SERVER = "http://127.0.0.1:8787";

/** 后端根地址：空字符串表示与网页同源（仅网页版有效） */
export const serverBase = signal(platform.os === "web" ? WEB_DEFAULT_SERVER : NATIVE_DEFAULT_SERVER);
/** 当前会话令牌（仅内存；记住我时另存 Storage） */
export const sessionToken = signal<string | null>(null);

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function defaultServerBase(): string {
  return platform.os === "web" ? WEB_DEFAULT_SERVER : NATIVE_DEFAULT_SERVER;
}

/** 规范化用户填写的服务器地址：空值回退到默认地址，缺少协议时补 http://，去掉末尾斜杠 */
export function normalizeServerBase(input: string): string {
  let value = input.trim();
  if (!value) return defaultServerBase();
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  value = value.replace(/\/+$/, "");
  return value;
}

export function apiUrl(path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  const base = serverBase();
  return base ? `${base}${p}` : p;
}

/** 给无法设置请求头的媒体地址附上 ?st= 会话令牌 */
export function withSessionToken(url: string): string {
  if (!url) return "";
  const token = sessionToken();
  if (!token) return url;
  return `${url}${url.includes("?") ? "&" : "?"}st=${encodeURIComponent(token)}`;
}

export function audioUrl(trackId: string): string {
  return withSessionToken(apiUrl(`/api/tracks/${encodeURIComponent(trackId)}/audio`));
}

export function coverUrl(coverArtId: string | undefined | null, size = 512): string {
  if (!coverArtId) return "";
  return withSessionToken(apiUrl(`/api/cover/${encodeURIComponent(coverArtId)}?size=${size}`));
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const hasBody = init.body !== undefined && init.body !== null;
  if (hasBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = sessionToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    method: init.method ?? "GET",
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) {
    let code = "http_error";
    let message = "请求失败";
    try {
      const data = (await response.json()) as {
        error?: { code?: unknown; message?: unknown };
      };
      if (typeof data?.error?.code === "string" && typeof data?.error?.message === "string") {
        code = data.error.code;
        message = data.error.message;
      }
    } catch {
      /* 忽略解析失败，使用默认错误 */
    }
    if (response.status === 401) {
      unauthorizedHandler?.();
    }
    throw new ApiError(response.status, code, message);
  }

  return (await response.json()) as T;
}
