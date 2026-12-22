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

const PROMPT = `You read a screenshot from a sportsbook app (e.g. Betano, German UI).
Return ONLY JSON, no other text:
{"sport":"basketball|football|hockey|american_football|other","match":"Home - Away if visible, else empty",
 "items":[{"type":"player|game","market":"...","name":"player or team name","team":"team of the player if shown","lines":[{"kind":"plus","value":19,"odds":1.55}]}]}

Markets (use exactly these keys):
- Player: points (Punkte), rebounds, assists, threes (Dreier / 3-Punkte-Würfe), pra (Punkte + Rebounds + Assists), dd (Double-Double)
- Game: winner (Sieger / Gewinner / Moneyline, incl. Verlängerung), handicap (Handicap / Spread), total (Gesamtpunkte Über/Unter), team_total (Punkte eines Teams Über/Unter)
- Anything else: use a short english key like "steals", "blocks", "quarter_total".

Line kinds:
- "19+" button with "1.55" below = at least 19 -> {"kind":"plus","value":19,"odds":1.55}
- "Über 14.5" / "Over 14.5" -> kind "over"; "Unter 14.5" / "Under 14.5" -> kind "under" (value 14.5)
- Double-Double "Ja" -> kind "yes", "Nein" -> kind "no" (value 0)
- Winner: one item per team, line {"kind":"pick","value":0,"odds":...}; name = that team
- Handicap: one item per team, line {"kind":"pick","value":-4.5,"odds":...} (value = the handicap shown for that team)

Rules:
- The market comes from the section title the row is under. One screenshot can contain several sections – give each row the market of its own section.
- NEVER invent values. Only output buttons that are actually visible in that row. Skip cut-off buttons whose numbers you cannot read.
- Copy player and team names exactly as written.`;

type AiEnv = { AI?: { run(model: string, input: unknown): Promise<any> } };

async function env(): Promise<AiEnv | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (await getCloudflareContext({ async: true })).env as never;
  } catch {
    return null;
  }
}

const KINDS = new Set(["plus", "over", "under", "yes", "no", "pick"]);
const SPORTS = new Set(["basketball", "football", "hockey", "american_football", "other"]);
const num = (v: unknown) => Number(String(v ?? "").replace(",", ".").replace(/[^0-9.+-]/g, ""));

/** Antwort der KI säubern: nur gültige Einträge behalten. Älteres Format {teams:[{players}]} wird übernommen. */
function cleanResult(raw: unknown) {
  const r = raw as { sport?: unknown; match?: unknown; market?: unknown; items?: unknown; teams?: unknown };
  let items: any[] = Array.isArray(r?.items) ? r.items : [];
  if (!items.length && Array.isArray(r?.teams)) {
    items = r.teams.flatMap((t: any) => (Array.isArray(t?.players) ? t.players : []).map((p: any) => ({ type: "player", market: r.market ?? "points", name: p?.name, team: t?.team, lines: p?.lines })));
  }
  const clean = items.slice(0, 80).map((i: any) => ({
    type: i?.type === "game" ? "game" : "player",
    market: String(i?.market ?? "").toLowerCase().replace(/[^a-z_]/g, "").slice(0, 30) || "points",
    name: String(i?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
    team: String(i?.team ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
    lines: (Array.isArray(i?.lines) ? i.lines : []).slice(0, 12).map((l: any) => ({
      kind: KINDS.has(l?.kind) ? l.kind : "plus",
      value: num(l?.value ?? l?.min ?? 0),
      odds: num(l?.odds),
    })).filter((l: any) => Number.isFinite(l.value) && Math.abs(l.value) < 400 && Number.isFinite(l.odds) && l.odds > 1 && l.odds < 100),
  })).filter((i: any) => (i.type === "game" || i.name.length > 2) && i.lines.length);
  return {
    sport: SPORTS.has(String(r?.sport)) ? String(r.sport) : "basketball",
    match: String(r?.match ?? "").slice(0, 80),
    items: clean,
  };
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
      max_tokens: 5000, temperature: 0,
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
