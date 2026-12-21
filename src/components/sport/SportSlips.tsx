"use client";

import { useMemo } from "react";
import SlipsView from "@/components/courtvision/SlipsView";
import type { SavedSlip, PickResult } from "@/components/courtvision/useSavedSlips";
import { useSportSlip, type SavedSportSlip } from "./useSportSlip";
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

const noSync = { token: "", setToken: () => {}, enabled: false, status: "", busy: false, run: async () => {} };

export default function SportSlips({ onRestored, teams = [] }: { onRestored?: () => void; teams?: TeamLogo[] }) {
  useSportSettle();
  const slip = useSportSlip();
  const allTeams = useMemo(() => rememberTeamLogos(teams), [teams]);
  const slips = useMemo(() => slip.saved.map((s) => toSavedSlip(s, allTeams)), [slip.saved, allTeams]);

  return (
    <SlipsView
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
