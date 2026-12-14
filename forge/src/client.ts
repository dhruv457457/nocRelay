import { invoke as send } from "@forge/bridge";
export async function invoke<T = unknown>(
  name: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const value = await send<T>(name, payload);
  return value && typeof value === "object" && "body" in value
    ? (value.body as T)
    : (value as T);
}
