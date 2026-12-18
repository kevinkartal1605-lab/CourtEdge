/**
 * „Tipps des Tages" für TikTok: holt die fertigen Pakete von der CourtEdge-Seite
 * und rechnet die stärksten Tipps für heute (deutsche Zeit, bis 6 Uhr morgen früh) aus.
 * Ausgabe: tips.json + kompakte Zeile im Log.
 */
import { writeFileSync } from "node:fs";

const SITE = process.env.SITE ?? "https://courtedge.kevinkartal1605.workers.dev";
const get = async (p: string) => { const r = await fetch(SITE + p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json() as Promise<any>; };

const berlin = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const now = new Date();
const today = berlin(now);
const end = new Date(`${today}T06:00:00+01:00`).getTime() + 24 * 3600000; // bis morgen 6 Uhr
const inWindow = (iso: string) => { const t = new Date(iso).getTime(); return t > now.getTime() - 30 * 60000 && t < end; };
const time = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
const anytime = (l: number) => (1 - Math.exp(-Math.max(0, l))) * 100;
const pois = (l: number, k: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

type Tip = { sport: string; title: string; detail: string; pct: number; time?: string; match?: string; logo?: string; headshot?: string };

async function main() {
  const tips: Record<string, Tip[]> = { nba: [], nfl: [], nhl: [], fussball: [] };

  // NBA – Spielerprognosen aus der Analyse (schon nur anstehende Spiele)
  try {
    const nba = await get("/api/analysis-picks");
    const seen = new Set<string>();
    for (const p of (nba.picks ?? []).sort((a: any, b: any) => b.probability - a.probability)) {
      if (typeof p.line !== "number" || !(p.line > 0)) continue; // ohne Linie kein Tipp
      const game = [p.team, p.opponent].sort().join("-");
      if (seen.has(game)) continue;
      seen.add(game);
      tips.nba.push({ sport: "NBA", title: `${p.player} über ${String(p.line).replace(".", ",")} Punkte`, detail: `Prognose ${String(p.projection).replace(".", ",")} Punkte · Saison Ø ${String(p.seasonAverage ?? "").replace(".", ",")}`, pct: p.probability, match: `${p.team} vs ${p.opponent}` });
      if (tips.nba.length === 3) break;
    }
  } catch (e) { console.log("NBA fehlt:", String(e)); }

  // NFL – Touchdown-Kandidaten
  try {
    const nfl = await get("/api/nfl");
    const pa = Object.values(nfl.teamGames ?? {}).flat().map((g: any) => g.pointsAgainst);
    const leaguePa = avg(pa) || 22;
    const games = (nfl.games ?? []).filter((g: any) => inWindow(g.date));
    const out: Tip[] = [];
    for (const m of games) for (const [own, opp] of [[m.home, m.away], [m.away, m.home]]) {
      const f = opp.avgAgainst ? Math.min(1.3, Math.max(0.75, opp.avgAgainst / leaguePa)) : 1;
      for (const p of (nfl.players ?? []).filter((x: any) => x.teamId === own.team.id && x.gamesPlayed >= 4)) {
        const td = (g: any) => (g.rushTd ?? 0) + (g.recTd ?? 0);
        const last = p.games.slice(0, 6);
        const pct = anytime((0.55 * avg(last.map(td)) + 0.45 * ((p.rushTd + p.recTd) / p.gamesPlayed)) * f);
        out.push({ sport: "NFL", title: `${p.name} Touchdown`, detail: `${p.rushTd + p.recTd} TDs in ${p.gamesPlayed} Spielen · ${p.position} ${p.teamAbbreviation}`, pct, time: time(m.date), match: `${m.away.team.abbreviation} @ ${m.home.team.abbreviation}`, headshot: p.headshot });
      }
    }
    tips.nfl = out.sort((a, b) => b.pct - a.pct).slice(0, 3);
  } catch (e) { console.log("NFL fehlt:", String(e)); }

  // NHL – Torschützen
  try {
    const nhl = await get("/api/nhl");
    const games = (nhl.games ?? []).filter((g: any) => inWindow(g.date));
    const leagueGa = avg((nhl.games ?? []).flatMap((g: any) => [g.home.avgGoalsAgainst, g.away.avgGoalsAgainst]).filter((x: any) => typeof x === "number")) || 3;
    const out: Tip[] = [];
    for (const m of games) for (const [own, opp] of [[m.home, m.away], [m.away, m.home]]) {
      const f = opp.avgGoalsAgainst ? Math.min(1.25, Math.max(0.8, opp.avgGoalsAgainst / leagueGa)) : 1;
      for (const p of (nhl.players ?? []).filter((x: any) => x.teamId === own.team.id && x.gamesPlayed >= 5)) {
        const last = p.games.slice(0, 10);
        const pct = anytime((0.6 * avg(last.map((g: any) => g.goals)) + 0.4 * (p.goals / p.gamesPlayed)) * f);
        out.push({ sport: "NHL", title: `${p.name} trifft`, detail: `${p.goals} Tore in ${p.gamesPlayed} Spielen · ${p.teamAbbreviation}`, pct, time: time(m.date), match: `${m.away.team.abbreviation} @ ${m.home.team.abbreviation}` });
      }
    }
    tips.nhl = out.sort((a, b) => b.pct - a.pct).slice(0, 2);
  } catch (e) { console.log("NHL fehlt:", String(e)); }

  // Fußball – stärkste Spielprognose (Sieg oder Über 2,5) aus Poisson
  try {
    const fb = await get("/api/football");
    const all = Object.values(fb.teams ?? {}).flatMap((t: any) => t.matches.slice(0, 10).map((m: any) => m.goalsFor));
    const la = avg(all) || 1.4;
    const out: Tip[] = [];
    for (const m of (fb.matches ?? []).filter((x: any) => inWindow(x.date))) {
      const h = m.home, a = m.away;
      if ([h.avgGoalsFor, a.avgGoalsFor, h.avgGoalsAgainst, a.avgGoalsAgainst].some((x) => typeof x !== "number")) continue;
      const lh = Math.max(0.2, (h.avgGoalsFor * a.avgGoalsAgainst) / la * 1.1), lA = Math.max(0.2, (a.avgGoalsFor * h.avgGoalsAgainst) / la * 0.9);
      let p1 = 0, p2 = 0, o = 0;
      for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) { const p = pois(lh, x) * pois(lA, y); if (x > y) p1 += p; if (y > x) p2 += p; if (x + y >= 3) o += p; }
      const label = `${h.team.name} – ${a.team.name}`;
      const base = { sport: "Fußball", time: time(m.date), match: `${m.league?.name ?? ""}` };
      out.push({ ...base, title: `${h.team.name} gewinnt`, detail: label, pct: p1 * 100 });
      out.push({ ...base, title: `${a.team.name} gewinnt`, detail: label, pct: p2 * 100 });
      out.push({ ...base, title: `Über 2,5 Tore`, detail: label, pct: o * 100 });
    }
    tips.fussball = out.sort((a, b) => b.pct - a.pct).slice(0, 2);
  } catch (e) { console.log("Fußball fehlt:", String(e)); }

  const result = { date: today, generatedAt: now.toISOString(), tips };
  writeFileSync("tips.json", JSON.stringify(result, null, 1));
  console.log("TIPS_JSON " + JSON.stringify(result));
}
main().catch((e) => { console.error(e); process.exit(1); });
