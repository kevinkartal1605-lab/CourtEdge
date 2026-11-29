/**
 * Übersetzt Fehlerantworten von ParlayAPI in verständliche deutsche Hinweise.
 * Der rohe Antworttext wird bewusst nicht angezeigt: Er ist für Nutzer unleserlich
 * und enthält teils Werbetexte des Anbieters.
 */

type ParlayErrorBody = {
  error?: string;
  message?: string;
  detail?: { error?: string; message?: string; [key: string]: unknown } | string;
  [key: string]: unknown;
};

const RESET_KEYS = ["resets_at", "reset_at", "period_end", "billing_period_end", "next_reset", "renews_at"];

function findResetDate(body: ParlayErrorBody | null): string | null {
  if (!body) return null;
  const sources = [body, typeof body.detail === "object" && body.detail ? body.detail : {}] as Record<string, unknown>[];
  for (const source of sources) {
    for (const key of RESET_KEYS) {
      const value = source[key];
      if (typeof value === "string" || typeof value === "number") {
        const date = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value);
        if (!Number.isNaN(date.getTime())) {
          return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });
        }
      }
    }
  }
  return null;
}

export function parlayErrorMessage(status: number, rawBody: string): string {
  let body: ParlayErrorBody | null = null;
  try {
    body = JSON.parse(rawBody) as ParlayErrorBody;
  } catch {
    body = null;
  }
  const detail = body && typeof body.detail === "object" && body.detail ? body.detail : null;
  const code = String(detail?.error ?? body?.error ?? "").toUpperCase();
  const text = `${code} ${rawBody}`.toLowerCase();

  if (code === "CREDIT_LIMIT_REACHED" || status === 402 || (status === 403 && text.includes("credit"))) {
    const reset = findResetDate(body);
    return `Dein Quoten-Kontingent bei ParlayAPI ist für diesen Abrechnungszeitraum aufgebraucht${reset ? ` (neue Credits ab ${reset})` : ""}. Die Analyse braucht die Buchmacherlinien und läuft wieder, sobald neue Credits verfügbar sind.`;
  }
  if (status === 401 || (status === 403 && text.includes("key"))) {
    return "ParlayAPI lehnt den API-Key ab. Bitte PARLAY_API_KEY in Vercel prüfen.";
  }
  if (status === 429) {
    return "ParlayAPI meldet zu viele Anfragen. Bitte in ein paar Minuten erneut versuchen.";
  }
  if (status >= 500) {
    return `ParlayAPI ist gerade nicht erreichbar (HTTP ${status}). Bitte später erneut versuchen.`;
  }
  return `ParlayAPI meldet einen Fehler (HTTP ${status}). Bitte später erneut versuchen.`;
}
