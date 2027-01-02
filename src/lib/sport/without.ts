/*
 * Mit/ohne starke Mitspieler für Fußball, Eishockey und NFL (wie bei der NBA).
 *
 * Für jedes Spiel eines Spielers wird markiert, welche starken Mitspieler gefehlt haben.
 * Ein Mitspieler „fehlt“, wenn das Team gespielt hat, er aber in dem Spiel nicht im
 * Spielprotokoll steht. Weil die Protokolle nur die letzten ~20 Spiele enthalten, zählt
 * das nur ab seinem ältesten bekannten Spiel.
 */

type Game = { eventId: string; date: string; without?: string[] };
type Player = { id: string; name: string; teamId: string; games: Game[] };

export function lastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(" ") : name;
}

/**
 * @param score   Stärke pro Spiel (z. B. Scorerpunkte je Spiel)
 * @param minScore Mindeststärke, um als „stark“ zu gelten
 * @param teamEvents Bekannte Spiele je Team (eventIds), sonst Spiele mit mind. 2 Spielern des Teams
 */
export function markWithoutTeammates<P extends Player>(
  players: P[],
  score: (p: P) => number,
  minScore: number,
  teamEvents: Record<string, Set<string>> = {},
  perTeam = 3,
): void {
  const byTeam = new Map<string, P[]>();
  for (const p of players) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) ?? []), p]);

  for (const [teamId, members] of byTeam) {
    const count = new Map<string, number>();
    for (const p of members) for (const g of p.games) count.set(g.eventId, (count.get(g.eventId) ?? 0) + 1);
    const known = teamEvents[teamId];
    const isTeamGame = (id: string) => (known?.has(id) ?? false) || (count.get(id) ?? 0) >= 2;

    const keys = members
      .filter((p) => p.games.length >= 3 && score(p) >= minScore)
      .sort((a, b) => score(b) - score(a))
      .slice(0, perTeam)
      .map((k) => {
        const own = k.games.filter((g) => isTeamGame(g.eventId));
        const dates = own.map((g) => g.date).sort();
        return { id: k.id, short: lastName(k.name), events: new Set(own.map((g) => g.eventId)), from: dates[0] ?? "" };
      })
      .filter((k) => k.from);
    if (!keys.length) continue;

    for (const p of members) {
      for (const g of p.games) {
        if (!isTeamGame(g.eventId)) continue;
        const out = keys.filter((k) => k.id !== p.id && g.date >= k.from && !k.events.has(g.eventId)).map((k) => k.short);
        if (out.length) g.without = out;
        else delete g.without;
      }
    }
  }
}
