import { ESPN_PATH, espnNumber, type FavSport } from "./stats";

/** Kleine ESPN-Helfer für Favoriten und Benachrichtigungen (je 1 Abfrage) */
const SITE = "https://site.api.espn.com/apis/site/v2/sports";
const COMMON = "https://site.api.espn.com/apis/common/v3/sports";

export type LogGame = { eventId: string; date: string; opponent: string; opponentAbbr: string; opponentLogo?: string; home: boolean; result?: string; stats: Record<string, number> };
export type SchedGame = { eventId: string; date: string; state: "pre" | "in" | "post"; detail: string; home: boolean; opponent: string; opponentAbbr: string; opponentLogo?: string; scoreFor: number | null; scoreAgainst: number | null };

const path = (sport: FavSport, league?: string) => (sport === "soccer" ? `soccer/${league ?? "ger.1"}` : ESPN_PATH[sport]);
async function json(url: string): Promise<any | null> {
  try { const r = await fetch(url, { headers: { Accept: "application/json" } }); return r.ok ? await r.json() : null; } catch { return null; }
}

export async function fetchGamelog(sport: FavSport, athleteId: string, league?: string): Promise<LogGame[]> {
  const data = await json(`${COMMON}/${path(sport, league)}/athletes/${athleteId}/gamelog`);
  if (!data) return [];
  const names: string[] = Array.isArray(data.names) ? data.names : [];
  const meta = data.events ?? {};
  const out: LogGame[] = [];
  for (const st of data.seasonTypes ?? []) {
    const type = String(st?.displayName ?? "").toLowerCase();
    if (type.includes("pre")) continue;
    for (const cat of st?.categories ?? []) {
      for (const ev of cat?.events ?? []) {
        const m = meta[String(ev?.eventId)];
        if (!m) continue;
        const stats: Record<string, number> = {};
        names.forEach((n, i) => { const v = espnNumber(ev?.stats?.[i]); if (v !== null) stats[n] = v; });
        out.push({
          eventId: String(ev.eventId), date: String(m.gameDate ?? ""),
          opponent: String(m?.opponent?.displayName ?? ""), opponentAbbr: String(m?.opponent?.abbreviation ?? ""), opponentLogo: m?.opponent?.logo,
          home: String(m?.atVs ?? "") !== "@", result: m?.gameResult ? `${m.gameResult} ${m.score ?? ""}`.trim() : undefined, stats,
        });
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((g) => (seen.has(g.eventId) ? false : (seen.add(g.eventId), true))).sort((a, b) => b.date.localeCompare(a.date));
}

export async function fetchSchedule(sport: FavSport, teamId: string, league?: string): Promise<SchedGame[]> {
  const data = await json(`${SITE}/${path(sport, league)}/teams/${teamId.toLowerCase()}/schedule`);
  const out: SchedGame[] = [];
  for (const e of data?.events ?? []) {
    const c = e?.competitions?.[0];
    const want = String(teamId).toLowerCase();
    const me = c?.competitors?.find((x: any) => String(x?.team?.id ?? x?.id) === want || String(x?.team?.abbreviation ?? "").toLowerCase() === want);
    const op = c?.competitors?.find((x: any) => x !== me);
    if (!me || !op) continue;
    const st = c?.status?.type ?? e?.status?.type ?? {};
    const score = (x: any) => espnNumber(x?.score?.value ?? x?.score?.displayValue ?? x?.score);
    out.push({
      eventId: String(e.id), date: String(e.date ?? c?.date ?? ""),
      state: (st.state ?? (st.completed ? "post" : "pre")) as SchedGame["state"], detail: String(st.shortDetail ?? st.detail ?? ""),
      home: me.homeAway === "home",
      opponent: String(op?.team?.displayName ?? ""), opponentAbbr: String(op?.team?.abbreviation ?? ""), opponentLogo: op?.team?.logos?.[0]?.href ?? op?.team?.logo,
      scoreFor: score(me), scoreAgainst: score(op),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Live-Werte aller Spieler eines laufenden Spiels: athleteId → (Name → Zahl) */
export async function fetchLiveStats(sport: FavSport, eventId: string, league?: string): Promise<{ state: string; detail: string; players: Record<string, Record<string, number>> } | null> {
  const data = await json(`${SITE}/${path(sport, league)}/summary?event=${eventId}`);
  if (!data) return null;
  const st = data?.header?.competitions?.[0]?.status?.type ?? {};
  const players: Record<string, Record<string, number>> = {};
  const put = (id: string, name: string, raw: unknown) => {
    const v = espnNumber(raw);
    if (v === null || !id) return;
    (players[id] ??= {})[name] = v;
  };
  for (const team of data?.boxscore?.players ?? []) {
    for (const group of team?.statistics ?? []) {
      const keys: string[] = (group?.keys ?? group?.names ?? []).map((k: string) => String(k).split("/")[0]);
      for (const a of group?.athletes ?? []) {
        const id = String(a?.athlete?.id ?? "");
        keys.forEach((k, i) => put(id, k, a?.stats?.[i]));
      }
    }
  }
  for (const team of data?.rosters ?? []) {
    for (const p of team?.roster ?? []) {
      const id = String(p?.athlete?.id ?? "");
      for (const s of p?.stats ?? []) put(id, String(s?.name ?? ""), s?.value);
    }
  }
  return { state: String(st.state ?? ""), detail: String(st.shortDetail ?? st.detail ?? ""), players };
}
