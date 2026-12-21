import { NextResponse } from "next/server";

/**
 * Liest einen Buchmacher-Screenshot (z. B. Betano „Punkte“) per Workers AI aus.
 * Antwort: { market, teams: [{ team, players: [{ name, lines: [{ kind, value, odds }] }] }] }
 *  kind "plus"  = „19+“ (mindestens 19)
 *  kind "over"  = „Über 14,5“, kind "under" = „Unter 14,5“
 */
export const dynamic = "force-dynamic";

const MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";
const MAX_IMAGE = 3_000_000; // Zeichen der data-URL (~2,2 MB Bild)

const PROMPT = `You read a screenshot from a sportsbook app (NBA player props, e.g. Betano).
Return ONLY JSON, no other text:
{"market":"points|rebounds|assists|threes|pra|other","teams":[{"team":"Team name or empty","players":[{"name":"Player name","lines":[{"kind":"plus","value":19,"odds":1.55}]}]}]}
Rules:
- A button like "19+" with "1.55" below means at least 19 at decimal odds 1.55 -> {"kind":"plus","value":19,"odds":1.55}.
- "Über 14.5" / "Over 14.5" with odds -> kind "over"; "Unter 14.5" / "Under 14.5" -> kind "under".
- market: read the section title (Punkte=points, Rebounds=rebounds, Assists=assists, Dreier/3-Punkte=threes, Punkte+Rebounds+Assists=pra).
- Include every player and every fully visible button. Skip cut-off buttons whose numbers you cannot read.
- Copy player names exactly as written.
- NEVER invent values. Only output buttons that are actually visible next to that player's name in the same row.
- If the section shows "19+"-style buttons, every line is kind "plus" – do not output "over"/"under" for it.
- Ignore other sections (game totals, team points, handicaps, quarter bets) and anything that is not a player row.`;

type AiEnv = { AI?: { run(model: string, input: unknown): Promise<any> } };

async function env(): Promise<AiEnv | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (await getCloudflareContext({ async: true })).env as never;
  } catch {
    return null;
  }
}

const KINDS = new Set(["plus", "over", "under"]);
const MARKETS = new Set(["points", "rebounds", "assists", "threes", "pra", "other"]);

/** Antwort der KI säubern: nur gültige Spieler/Linien behalten */
function cleanResult(raw: unknown) {
  const r = raw as { market?: unknown; teams?: unknown };
  const teams = (Array.isArray(r?.teams) ? r.teams : []).slice(0, 4).map((t: any) => ({
    team: String(t?.team ?? "").slice(0, 60),
    players: (Array.isArray(t?.players) ? t.players : []).slice(0, 30).map((p: any) => ({
      name: String(p?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
      lines: (Array.isArray(p?.lines) ? p.lines : []).slice(0, 12).map((l: any) => ({
        kind: KINDS.has(l?.kind) ? l.kind : "plus",
        value: Number(String(l?.value ?? l?.min ?? "").replace(",", ".")),
        odds: Number(String(l?.odds ?? "").replace(",", ".")),
      })).filter((l: any) => Number.isFinite(l.value) && l.value >= 0 && l.value < 100 && Number.isFinite(l.odds) && l.odds > 1 && l.odds < 100),
    })).filter((p: any) => p.name.length > 2 && p.lines.length),
  })).filter((t: any) => t.players.length);
  const market = MARKETS.has(String(r?.market)) ? String(r.market) : "points";
  return { market, teams };
}

function parseJson(text: string): unknown {
  const s = text.replace(/```(?:json)?/g, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

export async function POST(request: Request) {
  let image = "";
  try { image = String((await request.json())?.image ?? ""); } catch { /* leer */ }
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE) {
    return NextResponse.json({ error: "Bitte ein Bild (JPG/PNG) schicken." }, { status: 400 });
  }
  const e = await env();
  if (!e?.AI) return NextResponse.json({ error: "Bilderkennung ist hier nicht verfügbar." }, { status: 503 });
  try {
    const out = await e.AI.run(MODEL, {
      max_tokens: 4000, temperature: 0,
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: image } }] }],
    });
    const text = typeof out?.response === "string" ? out.response
      : typeof out?.choices?.[0]?.message?.content === "string" ? out.choices[0].message.content
      : out?.response ? JSON.stringify(out.response) : "";
    const parsed = parseJson(text);
    if (!parsed) return NextResponse.json({ error: "Das Bild konnte nicht gelesen werden." }, { status: 422 });
    return NextResponse.json(cleanResult(parsed));
  } catch (err) {
    const msg = String(err);
    const limit = /4006|daily free allocation|neurons/i.test(msg);
    return NextResponse.json({ error: limit ? "Tageslimit der Bilderkennung erreicht – morgen wieder." : "Bilderkennung fehlgeschlagen, bitte nochmal versuchen." }, { status: limit ? 429 : 502 });
  }
}
