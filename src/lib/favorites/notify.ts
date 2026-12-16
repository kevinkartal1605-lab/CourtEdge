/**
 * Benachrichtigungen für Favoriten – läuft im Cloudflare-Zeitplan (alle 2 Minuten).
 * Spiel startet bald · Line geschafft (live) · Line am Ende gehalten/verfehlt · Verletzung (stündlich).
 * Versand über den kostenlosen Expo-Push-Dienst an die CourtEdge-App.
 */
import { fetchLiveStats } from "./espn";
import { ESPN_PATH, PLAYER_STATS, TEAM_STATS, espnNumber, lineText, sportLabel, statValue, type FavSport } from "./stats";

type KV = { get(k: string, t: "json"): Promise<any>; put(k: string, v: string, o?: { expirationTtl?: number }): Promise<void> };
type Fav = { key: string; kind: "player" | "team" | "line" | "game"; date?: string; sport: FavSport; id: string; name: string; teamId?: string; league?: string; target?: "player" | "team"; stat?: string; unit?: string; line?: number; dir?: "OVER" | "UNDER" };
type Device = { id: string; token: string | null; favorites: Fav[] };
type Goal = { minute: string; player: string; teamId: string; own: boolean; penalty: boolean };
type Game = { eventId: string; sport: FavSport; league?: string; date: string; state: string; detail: string; teams: { id: string; abbr: string; name: string; score: number | null }[]; goals: Goal[] };
type Msg = { to: string; title: string; body: string; data?: Record<string, string> };

const SITE = "https://site.api.espn.com/apis/site/v2/sports";
const HREF: Record<FavSport, string> = { nba: "/", soccer: "/fussball", nhl: "/eishockey", nfl: "/nfl" };
const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

async function json(url: string): Promise<any | null> {
  try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch { return null; }
}

async function loadDevices(kv: KV): Promise<Device[]> {
  const index = ((await kv.get("fav-index", "json").catch(() => null)) as string[] | null) ?? [];
  const rows = await Promise.all(index.map(async (id) => ({ id, row: await kv.get(`fav:${id}`, "json").catch(() => null) })));
  return rows.filter((r) => r.row?.token && Array.isArray(r.row.favorites) && r.row.favorites.length)
    .map((r) => ({ id: r.id, token: r.row.token as string, favorites: r.row.favorites as Fav[] }));
}

async function scoreboard(sport: FavSport, league?: string): Promise<Game[]> {
  const path = sport === "soccer" ? `soccer/${league}` : ESPN_PATH[sport];
  const data = await json(`${SITE}/${path}/scoreboard`);
  return (data?.events ?? []).map((e: any) => {
    const c = e?.competitions?.[0];
    const st = c?.status?.type ?? e?.status?.type ?? {};
    return {
      eventId: String(e.id), sport, league, date: String(e.date ?? ""), state: String(st.state ?? ""), detail: String(st.shortDetail ?? ""),
      teams: (c?.competitors ?? []).map((x: any) => ({ id: String(x?.team?.id ?? ""), abbr: String(x?.team?.abbreviation ?? ""), name: String(x?.team?.shortDisplayName ?? x?.team?.displayName ?? ""), score: espnNumber(x?.score) })),
      // Fußball: Torschützen stehen direkt im Spielplan
      goals: sport !== "soccer" ? [] : (c?.details ?? []).filter((d: any) => d?.scoringPlay).map((d: any) => ({
        minute: String(d?.clock?.displayValue ?? ""), player: String(d?.athletesInvolved?.[0]?.shortName ?? d?.athletesInvolved?.[0]?.displayName ?? ""),
        teamId: String(d?.team?.id ?? ""), own: Boolean(d?.ownGoal), penalty: Boolean(d?.penaltyKick),
      })),
    } as Game;
  });
}

const teamOf = (g: Game, teamId?: string) => {
  if (!teamId) return undefined;
  const t = teamId.toLowerCase();
  return g.teams.find((x) => x.id === teamId || x.abbr.toLowerCase() === t);
};
const label = (g: Game) => g.teams.map((t) => t.abbr || t.name).reverse().join(" @ ");

export async function runNotifications(kv: KV, now = Date.now()): Promise<string> {
  const devices = await loadDevices(kv);
  if (!devices.length) return "keine Geräte";

  // Welche Spielpläne brauchen wir?
  const boards = new Map<string, { sport: FavSport; league?: string }>();
  for (const d of devices) for (const f of d.favorites) {
    if (f.sport === "soccer" && !f.league) continue;
    boards.set(`${f.sport}:${f.league ?? ""}`, { sport: f.sport, league: f.sport === "soccer" ? f.league : undefined });
  }
  const games = (await Promise.all(Array.from(boards.values()).slice(0, 8).map((b) => scoreboard(b.sport, b.league)))).flat();

  const summaries = new Map<string, Promise<Record<string, Record<string, number>> | null>>();
  const live = (g: Game) => {
    if (!summaries.has(g.eventId)) {
      if (summaries.size >= 10) return Promise.resolve(null);
      summaries.set(g.eventId, fetchLiveStats(g.sport, g.eventId, g.league).then((s) => s?.players ?? null));
    }
    return summaries.get(g.eventId)!;
  };

  const msgs: Msg[] = [];
  for (const d of devices) {
    const sent = ((await kv.get(`notified:${d.id}`, "json").catch(() => null)) as Record<string, number> | null) ?? {};
    const before = Object.keys(sent).length;
    const send = (key: string, title: string, body: string, sport: FavSport) => {
      if (sent[key]) return;
      sent[key] = now;
      msgs.push({ to: d.token!, title, body, data: { url: HREF[sport] } });
    };
    /** Fußball: jede Torszene einmal melden */
    const goalAlerts = (g: Game) => {
      if (g.sport !== "soccer" || (g.state !== "in" && g.state !== "post")) return;
      const [h, a] = g.teams;
      if (!h || !a || h.score === null || a.score === null) return;
      const total = h.score + a.score;
      for (let n = 1; n <= total; n++) {
        const goal = g.goals[n - 1];
        // Nur das neueste Tor ausführlich, ältere (z. B. beim ersten Durchlauf) still als erledigt merken
        if (n < total) { if (!sent[`goal:${g.eventId}:${n}`]) sent[`goal:${g.eventId}:${n}`] = now; continue; }
        const scorer = goal?.player ? ` – ${goal.player}${goal.penalty ? " (Elfmeter)" : ""}${goal.own ? " (Eigentor)" : ""}${goal.minute ? ` ${goal.minute}` : ""}` : "";
        send(`goal:${g.eventId}:${n}`, `⚽ Tor! ${h.name} ${h.score}:${a.score} ${a.name}`, `${scorer.replace(/^ – /, "") || g.detail}`, "soccer");
      }
    };
    const alerted = new Set<string>();
    for (const f of d.favorites) {
      // Gemerkte Spiele: Nachricht bei Anfang und Ende
      if (f.kind === "game") {
        const g = games.find((x) => x.sport === f.sport && x.eventId === f.id);
        if (!g) continue;
        const score = () => {
          const [h, a] = g.teams;
          if (!a || !h || a.score === null || h.score === null) return label(g);
          return g.sport === "soccer" ? `${h.name} ${h.score}:${a.score} ${a.name}` : `${a.abbr || a.name} ${a.score} : ${h.score} ${h.abbr || h.name}`;
        };
        const icon = f.sport === "nba" ? "🏀" : f.sport === "nhl" ? "🏒" : f.sport === "nfl" ? "🏈" : "⚽";
        if (g.state === "in") send(`gstart:${g.eventId}`, `${icon} Los geht's: ${f.name}`, `${sportLabel[f.sport]} – das Spiel läuft`, f.sport);
        if (!alerted.has(g.eventId)) { alerted.add(g.eventId); goalAlerts(g); }
        if (g.state === "post") send(`gend:${g.eventId}`, `🏁 Endstand: ${f.name}`, score(), f.sport);
        continue;
      }
      const teamId = f.kind === "team" || f.target === "team" ? f.id : f.teamId;
      const game = games.find((g) => g.sport === f.sport && teamOf(g, teamId) && (g.state === "in" || g.state === "post" || new Date(g.date).getTime() > now - 6 * 3600000));
      if (!game) continue;
      const start = new Date(game.date).getTime();
      // Fußball-Teams als Favorit: auch Tore melden
      if (f.kind === "team" && !alerted.has(game.eventId)) { alerted.add(game.eventId); goalAlerts(game); }

      // 1) Spiel startet bald (nur Spieler/Teams, nicht jede Line einzeln)
      if (f.kind !== "line" && game.state === "pre" && start - now <= 35 * 60000 && start - now > -5 * 60000) {
        const t = new Date(start).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
        send(`start:${game.eventId}:${teamId}`, `${sportLabel[f.sport]}: Gleich geht's los`, `${f.name} – ${label(game)} um ${t} Uhr`, f.sport);
      }
      if (f.kind !== "line" || f.line === undefined) continue;

      // 2) Lines: aktueller Wert
      let value: number | null = null;
      if (f.target === "team") {
        const me = teamOf(game, f.id); const op = game.teams.find((x) => x !== me);
        if (me?.score != null && op?.score != null) value = f.stat === "for" ? me.score : f.stat === "against" ? op.score : me.score + op.score;
        if (!TEAM_STATS[f.stat ?? ""]) value = null;
      } else if (game.state === "in" || game.state === "post") {
        const def = PLAYER_STATS[f.sport]?.[f.stat ?? ""];
        const box = def ? await live(game) : null;
        const mine = box?.[f.id];
        value = mine && def ? statValue(mine, def) : null;
      }
      if (value === null) continue;
      const text = lineText(f);
      const yesNo = f.stat === "dd" || f.stat === "td";
      if (game.state === "in" && f.dir !== "UNDER" && value > f.line) {
        send(`hit:${f.key}:${game.eventId}`, `✅ Line geschafft: ${f.name}`, yesNo ? `${text} – geschafft (${game.detail})` : `${text} – steht bei ${fmt(value)} (${game.detail})`, f.sport);
      }
      if (game.state === "in" && f.dir === "UNDER" && value > f.line) {
        send(`over:${f.key}:${game.eventId}`, `❌ Line verloren: ${f.name}`, yesNo ? `${text} – ist schon passiert (${game.detail})` : `${text} – schon ${fmt(value)} (${game.detail})`, f.sport);
      }
      if (game.state === "post") {
        const won = f.dir === "UNDER" ? value < f.line : value > f.line;
        send(`final:${f.key}:${game.eventId}`, won ? `✅ Durch: ${f.name}` : `❌ Nicht geschafft: ${f.name}`, yesNo ? `${text} (${label(game)})` : `${text} – Endstand ${fmt(value)} (${label(game)})`, f.sport);
      }
    }
    if (Object.keys(sent).length !== before) {
      // Alte Einträge nach 3 Tagen vergessen
      for (const [k, t] of Object.entries(sent)) if (now - t > 3 * 86400000) delete sent[k];
      await kv.put(`notified:${d.id}`, JSON.stringify(sent));
    }
  }
  await push(msgs);
  return `${devices.length} Geräte, ${games.length} Spiele, ${msgs.length} Nachrichten`;
}

/** Stündlich: Verletzungsstatus der Favoriten-Spieler prüfen */
export async function runInjuryCheck(kv: KV, budget = 30): Promise<string> {
  const devices = await loadDevices(kv);
  const players = new Map<string, Fav>();
  for (const d of devices) for (const f of d.favorites) {
    if (f.kind === "team" || f.target === "team") continue;
    if (f.sport === "soccer" && !f.league) continue;
    players.set(`${f.sport}:${f.id}`, f);
  }
  const state = ((await kv.get("injury-state", "json").catch(() => null)) as Record<string, string> | null) ?? {};
  const list = Array.from(players.entries()).slice(0, budget);
  const msgs: Msg[] = [];
  let changed = false;
  await Promise.all(list.map(async ([k, f]) => {
    const path = f.sport === "soccer" ? `soccer/${f.league}` : ESPN_PATH[f.sport];
    const data = await json(`https://site.api.espn.com/apis/common/v3/sports/${path}/athletes/${f.id}`);
    if (!data) return;
    const inj = Array.isArray(data.injuries) ? data.injuries[0] : undefined;
    const status = inj?.status ? String(inj.status) : "Active";
    if ((state[k] ?? "Active") === status) return;
    const had = k in state;
    state[k] = status; changed = true;
    if (!had && status === "Active") return; // erstes Mal gesehen und fit – nichts melden
    const de: Record<string, string> = { "Day-To-Day": "fraglich (täglich)", Out: "fällt aus", Questionable: "fraglich", Doubtful: "unwahrscheinlich", Probable: "wahrscheinlich dabei", "Injured Reserve": "verletzt (IR)", Suspension: "gesperrt", Active: "wieder fit" };
    for (const d of devices) if (d.favorites.some((x) => x.sport === f.sport && x.id === f.id && x.target !== "team" && x.kind !== "team")) {
      msgs.push({ to: d.token!, title: status === "Active" ? `💪 ${f.name} ist wieder fit` : `🚑 ${f.name}: ${de[status] ?? status}`, body: inj?.shortComment ? String(inj.shortComment).slice(0, 160) : `${sportLabel[f.sport]} – Status geändert`, data: { url: HREF[f.sport] } });
    }
  }));
  if (changed) await kv.put("injury-state", JSON.stringify(state));
  await push(msgs);
  return `${list.length} Spieler geprüft, ${msgs.length} Nachrichten`;
}

async function push(msgs: Msg[]) {
  if (!msgs.length) return;
  await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(msgs.slice(0, 100).map((m) => ({ ...m, sound: "default", channelId: "default", priority: "high" }))),
  }).then((r) => console.log("Push:", r.status)).catch((e) => console.log("Push-Fehler", String(e)));
}
