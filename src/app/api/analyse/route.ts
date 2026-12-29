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

/** Wettschein-Screenshot (bereits gespielte Wette): jede Auswahl = ein Eintrag mit genau einer Linie */
const SLIP_PROMPT = `You read a screenshot of a PLACED BET SLIP from a sportsbook app (e.g. Betano "Meine Wetten" / "Wettschein", German UI).
Each selection of the bet (single, Kombi/accumulator or Bet Builder) is one leg. A slip can mix sports and games.
Return ONLY JSON, no other text:
{"stake":5,"total_odds":4.75,"items":[{"sport":"basketball","match":"Utah Jazz - Indiana Pacers","date":"2026-12-26T23:00","type":"player","market":"points","name":"player or team name","team":"team of the player if shown","lines":[{"kind":"plus","value":19,"odds":1.55}]}]}

sport per leg: basketball | hockey (Eishockey) | american_football (NFL) | football (Fußball/Soccer).
match: the game exactly as written ("Home - Away"); if the two teams stand on two lines, join them as "Line1 - Line2". date: kick-off as ISO local time if shown, else "".

Markets (use exactly these keys):
- Basketball player: points (Punkte), rebounds, assists, threes (Dreier), pra (Punkte + Rebounds + Assists), dd (Double-Double), td (Triple-Double)
- Hockey/NFL player: scorer (Torschütze jederzeit / Touchdown-Scorer jederzeit) -> kind "yes"
- Football player: scorer (Torschütze jederzeit), scorer2 (trifft 2+ mal) -> kind "yes"
- winner = Sieger / Gewinner inkl. Verlängerung / Moneyline (name = picked team)
- 1x2 = Endergebnis / 3-Weg / reguläre Spielzeit (name = picked team, or "Unentschieden" for X)
- dc = Doppelte Chance (name exactly like "Home / X", "X / Away" or "Home / Away")
- handicap = Handicap / Spread / Puck Line (name = picked team)
- total = Gesamtpunkte / Gesamttore Über/Unter; team_total = Punkte/Tore eines Teams Über/Unter (name = that team)
- btts = Beide Teams treffen (kind "yes" or "no")
- Anything else: short english key.

Line kinds (exactly ONE line per leg):
- "19+" / "19 oder mehr" -> {"kind":"plus","value":19}
- "Über 14.5" -> kind "over"; "Unter 14.5" -> kind "under" (value 14.5)
- Ja -> kind "yes" (value 0), Nein -> kind "no"
- winner / 1x2 / dc -> {"kind":"pick","value":0}
- handicap -> {"kind":"pick","value":-4.5} (the handicap of the picked team)
- odds = the odds of that single selection. Inside a Bet Builder (no single odds shown) use 0.

Rules:
- stake = Einsatz in EUR if visible (else 0), total_odds = Gesamtquote if visible (else 0).
- Only if a player is written WITH a comma ("Lastname, Firstname") return "Firstname Lastname". Without a comma copy the name exactly in the order shown (e.g. "Tre Jones").
- Betano also shows player points as "<Player> Gesamtpunkte" with a line like "10+" -> type "player", market "points", name = the player (WITHOUT the word Gesamtpunkte), kind "plus".
- "Gesamtpunkte <Team>" with Über/Unter -> type "game", market "team_total", name = the team.
- Handicap like "Chicago Bulls +14.5" -> name = "Chicago Bulls" (the team in the selection line, NOT the first team of the match).
- "team" is only for player legs (the player's team); leave it "" for game legs. Only "Gesamtpunkte" without a player/team name = total.
- Dates like "30/12/2026, 01:00" -> "2026-12-30T01:00".
- NEVER invent legs or values. Copy team names exactly as written.`;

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
function cleanResult(raw: unknown, slip = false) {
  const r = raw as { sport?: unknown; match?: unknown; market?: unknown; items?: unknown; teams?: unknown };
  let items: any[] = Array.isArray(r?.items) ? r.items : [];
  if (!items.length && Array.isArray(r?.teams)) {
    items = r.teams.flatMap((t: any) => (Array.isArray(t?.players) ? t.players : []).map((p: any) => ({ type: "player", market: r.market ?? "points", name: p?.name, team: t?.team, lines: p?.lines })));
  }
  const clean = items.slice(0, 80).map((i: any) => ({
    type: i?.type === "game" ? "game" : "player",
    market: String(i?.market ?? "").toLowerCase().replace(/[^a-z_]/g, "").slice(0, 30) || "points",
    // „Nachname, Vorname“ (Betano-Wettschein) → „Vorname Nachname“
    name: String(i?.name ?? "").replace(/\s+/g, " ").trim().replace(/^([^,]+?)\s*,\s*([^,]+)$/, "$2 $1").slice(0, 60),
    team: String(i?.team ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
    ...(slip ? {
      sport: SPORTS.has(String(i?.sport)) ? String(i.sport) : "basketball",
      match: String(i?.match ?? "").replace(/\s+/g, " ").trim().slice(0, 90),
      date: String(i?.date ?? "").slice(0, 25),
    } : {}),
    lines: (Array.isArray(i?.lines) ? i.lines : []).slice(0, 12).map((l: any) => ({
      kind: KINDS.has(l?.kind) ? l.kind : "plus",
      value: num(l?.value ?? l?.min ?? 0),
      odds: num(l?.odds),
    })).filter((l: any) => Number.isFinite(l.value) && Math.abs(l.value) < 400 && Number.isFinite(l.odds) && (slip ? l.odds === 0 || (l.odds > 1 && l.odds < 100) : l.odds > 1 && l.odds < 100)),
  })).filter((i: any) => (i.type === "game" || i.name.length > 2) && i.lines.length);
  if (slip) for (const i of clean as any[]) {
    // „Tre Jones Gesamtpunkte“ / „Gesamtpunkte Charlotte Hornets“: Wort entfernen
    i.name = i.name.replace(/\s*gesamtpunkte\s*/i, " ").trim();
    // „10+“ gibt es nur bei Spielerpunkten – Gesamt-/Teampunkte haben immer Über/Unter
    if ((i.market === "total" || i.market === "team_total") && i.lines[0]?.kind === "plus" && i.name) { i.market = "points"; i.type = "player"; }
    // Basketball-„Gesamtpunkte“ unter 150 mit Teamname = Teampunkte (ein ganzes Spiel hat 200+)
    if (i.market === "total" && i.sport === "basketball" && i.name && !/gesamt|spiel|total/i.test(i.name) && (i.lines[0]?.value ?? 999) < 160) i.market = "team_total";
    if (i.market === "team_total" || i.market === "total") i.type = "game";
  }
  return {
    stake: num((r as { stake?: unknown }).stake) || 0,
    totalOdds: num((r as { total_odds?: unknown }).total_odds) || 0,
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
  let image = "", slip = false;
  try { const b = await request.json(); image = String(b?.image ?? ""); slip = b?.mode === "slip"; } catch { /* leer */ }
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE) {
    return NextResponse.json({ error: "Bitte ein Bild (JPG/PNG) schicken." }, { status: 400 });
  }
  const e = await env();
  if (!e?.AI) return NextResponse.json({ error: "Bilderkennung ist hier nicht verfügbar." }, { status: 503 });
  try {
    const out = await e.AI.run(MODEL, {
      max_tokens: 5000, temperature: 0,
      messages: [{ role: "user", content: [{ type: "text", text: slip ? SLIP_PROMPT : PROMPT }, { type: "image_url", image_url: { url: image } }] }],
    });
    const text = typeof out?.response === "string" ? out.response
      : typeof out?.choices?.[0]?.message?.content === "string" ? out.choices[0].message.content
      : out?.response ? JSON.stringify(out.response) : "";
    const parsed = parseJson(text);
    if (!parsed) return NextResponse.json({ error: "Das Bild konnte nicht gelesen werden." }, { status: 422 });
    return NextResponse.json(cleanResult(parsed, slip));
  } catch (err) {
    const msg = String(err);
    const limit = /4006|daily free allocation|neurons/i.test(msg);
    return NextResponse.json({ error: limit ? "Tageslimit der Bilderkennung erreicht – morgen wieder." : "Bilderkennung fehlgeschlagen, bitte nochmal versuchen." }, { status: limit ? 429 : 502 });
  }
}
