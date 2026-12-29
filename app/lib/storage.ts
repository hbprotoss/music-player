/* ==========================================================================
   拾音 SHIYIN · 本地存储（NSH Storage，异步）
   所有写入静默失败（如配额已满），读取失败回退到默认值。
   ========================================================================== */
import { Storage } from "nsh";

export async function getItem(key: string): Promise<string | null> {
  try {
    const value = await Storage.getItem(key);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export function setItem(key: string, value: string): void {
  try {
    void Storage.setItem(key, value).catch(() => {});
  } catch {
    /* 忽略 */
  }
}

export function removeItem(key: string): void {
  try {
    void Storage.removeItem(key).catch(() => {});
  } catch {
    /* 忽略 */
  }
}

export function parseJSON(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export async function readJSON(key: string, fallback: unknown = null): Promise<unknown> {
  const parsed = parseJSON(await getItem(key));
  return parsed === null ? fallback : parsed;
}

export function writeJSON(key: string, value: unknown): void {
  try {
    setItem(key, JSON.stringify(value));
  } catch {
    /* 忽略 */
  }
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
