/**
 * Zugriff auf den Cloudflare-KV-Speicher (Binding "DATA" in wrangler.jsonc).
 * Außerhalb von Cloudflare (lokal, Vercel) gibt es keinen Speicher: dann null.
 */
export type DataStore = {
  get(key: string, type: "json" | "stream" | "text"): Promise<any>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

export async function getDataStore(): Promise<DataStore | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    return ((env as Record<string, unknown>).DATA as DataStore | undefined) ?? null;
  } catch {
    return null;
  }
}
