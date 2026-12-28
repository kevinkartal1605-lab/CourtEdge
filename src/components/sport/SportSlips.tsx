"use client";

import { useEffect, useMemo, useState } from "react";
import SlipsView from "@/components/courtvision/SlipsView";
import { copyToNbaSlips, readNbaSlips, type SavedSlip, type PickResult } from "@/components/courtvision/useSavedSlips";
import { copySlipTo, isInScope, slipTarget, useSportSlip, type SavedSportSlip } from "./useSportSlip";
import { useSportSettle } from "./useSportSettle";
import { legToPick, rememberTeamLogos, type TeamLogo } from "./SportKombi";

/**
 * Scheine für Fußball, Eishockey und NFL – dieselbe Ansicht wie bei der NBA
 * (Übersicht, Bilanz, Teilen, Auswerten mit Dashboard/Ticket/Knapp-o-Meter/Story und TikTok).
 * Ausgewertet wird automatisch über /api/sport-settle.
 */

function toSavedSlip(s: SavedSportSlip, teams: TeamLogo[]): SavedSlip {
  return {
    id: s.id,
    createdAt: s.createdAt,
    stake: s.stake,
    status: s.status,
    picks: s.legs.map((leg) => {
      const r = s.results?.[leg.id];
      const result: PickResult = r?.hit === true ? "gewonnen" : r?.hit === false ? "verloren" : r?.void ? "void" : "offen";
      let first = r?.text ? Number(r.text.split(" / ")[0].replace(/\./g, "").replace(",", ".")) : Number.NaN;
      // Handicap: Differenz aus Sicht des getippten Teams (Gast = umgedrehtes Vorzeichen)
      const away = leg.sport === "Fußball" ? leg.matchLabel.split(" – ")[1] : leg.matchLabel.split(" @ ")[0];
      if (/Handicap|Puck/i.test(leg.market ?? leg.label) && away && (leg.market ?? leg.label).startsWith(away)) first = -first;
      const pick = legToPick(leg, teams);
      return {
        ...pick,
        result,
        actualValue: Number.isFinite(first) ? (pick.binary ? (r?.hit ? 1 : 0) : first) : undefined,
        resultReason: r?.reason ?? (r?.score ? `Endstand ${r.score}` : !leg.spec && !leg.nbaPick && result === "offen" ? "Bitte von Hand werten" : undefined),
      };
    }),
  };
}

const AREA = { nba: "NBA", fussball: "Fußball", eishockey: "Eishockey", nfl: "NFL", bbeu: "BB Int.", alle: "" } as const;

const noSync = { token: "", setToken: () => {}, enabled: false, status: "", busy: false, run: async () => {} };

export default function SportSlips({ onRestored, teams = [] }: { onRestored?: () => void; teams?: TeamLogo[] }) {
  useSportSettle();
  const slip = useSportSlip();
  const allTeams = useMemo(() => rememberTeamLogos(teams), [teams]);
  const slips = useMemo(() => slip.saved.map((s) => toSavedSlip(s, allTeams)), [slip.saved, allTeams]);

  // Nur im gemeinsamen Topf (Top-Tipps/Analyse): Scheine in den Bereich ihrer Sportart kopieren
  const [nbaIds, setNbaIds] = useState<Set<string>>(new Set());
  const readNba = () => setNbaIds(new Set((readNbaSlips() ?? []).map((s) => String(s.id))));
  useEffect(readNba, []);
  const copyInfo = (id: string) => {
    const saved = slip.saved.find((s) => s.id === id);
    const target = saved ? slipTarget(saved) : null;
    if (!target || target === "alle") return null;
    return { area: AREA[target], done: target === "nba" ? nbaIds.has(id) : isInScope(target, id) };
  };
  const copyToArea = (ids: string[]) => {
    let ok = 0;
    for (const id of ids) {
      const saved = slip.saved.find((s) => s.id === id);
      const target = saved ? slipTarget(saved) : null;
      if (!saved || !target || target === "alle") continue;
      if (target === "nba" ? copyToNbaSlips(toSavedSlip(saved, allTeams)) : copySlipTo(target, saved)) ok++;
    }
    readNba();
    return ok;
  };

  return (
    <SlipsView
      copy={slip.scope === "alle" ? { info: copyInfo, run: copyToArea } : undefined}
      savedSlips={slips}
      setSavedSlips={(update) => {
        const next = update(slips);
        slips.filter((s) => !next.some((n) => n.id === s.id)).forEach((s) => slip.deleteSaved(s.id));
      }}
      sync={noSync as never}
      forecasts={[]}
      hideSync
      onRestore={(s) => {
        const saved = slip.saved.find((x) => x.id === s.id);
        if (saved) { slip.addMany(saved.legs); onRestored?.(); }
      }}
    />
  );
}
