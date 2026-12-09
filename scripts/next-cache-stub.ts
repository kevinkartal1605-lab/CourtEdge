// Ersatz für "next/cache" außerhalb von Next.js (GitHub Action "ESPN-Daten"):
// unstable_cache ruft dort einfach die Funktion direkt auf.
export function unstable_cache<T extends (...args: any[]) => Promise<any>>(fn: T, _keyParts?: string[], _options?: unknown): T {
  return fn;
}
