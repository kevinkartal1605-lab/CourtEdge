"use client";

/* Gemeinsame Helfer für die CourtVision-Ansichten: Logos, Bilder, Zahlenformat. */

import { useState } from "react";
import {
  CircleDot,
} from "lucide-react";
import styles from "./CourtVisionDashboard.module.css";

const TEAM_LOGO_CODES: Record<string, string> = {
  ATL: "atl", BOS: "bos", BKN: "bkn", CHA: "cha", CHI: "chi",
  CLE: "cle", DAL: "dal", DEN: "den", DET: "det", GSW: "gs",
  HOU: "hou", IND: "ind", LAC: "lac", LAL: "lal", MEM: "mem",
  MIA: "mia", MIL: "mil", MIN: "min", NOP: "no", NYK: "ny",
  OKC: "okc", ORL: "orl", PHI: "phi", PHX: "phx", POR: "por",
  SAC: "sac", SAS: "sa", TOR: "tor", UTA: "utah", WAS: "was",
};

export function getTeamLogo(abbreviation: string): string {
  const code =
    TEAM_LOGO_CODES[abbreviation.toUpperCase()] ??
    abbreviation.toLowerCase();

  return `https://a.espncdn.com/i/teamlogos/nba/500/${code}.png`;
}

const TEAM_NAME_CODES: Record<string, string> = {
  "atlanta hawks": "ATL", "boston celtics": "BOS", "brooklyn nets": "BKN", "charlotte hornets": "CHA",
  "chicago bulls": "CHI", "cleveland cavaliers": "CLE", "dallas mavericks": "DAL", "denver nuggets": "DEN",
  "detroit pistons": "DET", "golden state warriors": "GSW", "houston rockets": "HOU", "indiana pacers": "IND",
  "la clippers": "LAC", "los angeles clippers": "LAC", "los angeles lakers": "LAL", "memphis grizzlies": "MEM",
  "miami heat": "MIA", "milwaukee bucks": "MIL", "minnesota timberwolves": "MIN", "new orleans pelicans": "NOP",
  "new york knicks": "NYK", "oklahoma city thunder": "OKC", "orlando magic": "ORL", "philadelphia 76ers": "PHI",
  "phoenix suns": "PHX", "portland trail blazers": "POR", "sacramento kings": "SAC", "san antonio spurs": "SAS",
  "toronto raptors": "TOR", "utah jazz": "UTA", "washington wizards": "WAS",
};

export function resolveTeamAbbreviation(abbreviation?: string, opponentName?: string): string {
  const raw = String(abbreviation ?? "").trim().toUpperCase();
  if (TEAM_LOGO_CODES[raw]) return raw;
  const name = String(opponentName ?? "").trim().toLowerCase();
  const normalizedName = name
    .replace(/^(?:vs\.?|at|@)\s*/i, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (TEAM_NAME_CODES[normalizedName]) return TEAM_NAME_CODES[normalizedName];

  const abbreviationMatch = normalizedName.toUpperCase().match(/\b(ATL|BOS|BKN|CHA|CHI|CLE|DAL|DEN|DET|GSW|HOU|IND|LAC|LAL|MEM|MIA|MIL|MIN|NOP|NYK|OKC|ORL|PHI|PHX|POR|SAC|SAS|TOR|UTA|WAS)\b/);
  if (abbreviationMatch) return abbreviationMatch[1];

  const matchingTeam = Object.entries(TEAM_NAME_CODES).find(([teamName]) => normalizedName.includes(teamName));
  return matchingTeam?.[1] ?? raw;
}

export function getPlayerImage(playerId: string): string {
  return `https://a.espncdn.com/i/headshots/nba/players/full/${playerId}.png`;
}

export function valueText(value: number): string {
  return Number(value).toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function optionalValue(value?: number): string {
  return value === undefined || value === null
    ? "–"
    : valueText(value);
}

export function percentValue(value?: number): string {
  if (
    value === undefined ||
    value === null ||
    !Number.isFinite(value)
  ) {
    return "–";
  }

  const normalized =
    value >= 0 && value <= 1 ? value * 100 : value;

  return `${normalized.toLocaleString("de-DE", {
    maximumFractionDigits: 1,
  })}%`;
}

export function shortDate(date: string): string {
  if (!date) return "–";

  return date.replace(
    /^(\d{1,2})\.(\d{1,2})\.20(\d{2})$/,
    "$1.$2.$3"
  );
}

export function shootingLine(
  made?: number,
  attempted?: number
): string {
  if (made === undefined || attempted === undefined) {
    return "–";
  }

  return `${valueText(made)} / ${valueText(attempted)}`;
}

export function shootingPercentage(
  made?: number,
  attempted?: number,
  supplied?: number
): string {
  if (
    made !== undefined &&
    attempted !== undefined &&
    attempted > 0
  ) {
    return `${((made / attempted) * 100).toLocaleString("de-DE", {
      maximumFractionDigits: 1,
    })}%`;
  }

  return percentValue(supplied);
}

export function TeamLogo({
  abbreviation,
  size = 42,
}: {
  abbreviation: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        display: "grid",
        placeItems: "center",
      }}
    >
      {failed ? (
        <strong style={{ fontSize: size * 0.3 }}>
          {abbreviation}
        </strong>
      ) : (
        <img
          src={getTeamLogo(abbreviation)}
          alt={`${abbreviation} Logo`}
          loading="lazy"
          onError={() => setFailed(true)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
          }}
        />
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyIcon}>
        <CircleDot size={19} />
      </div>
      <h3 className={styles.emptyTitle}>{title}</h3>
      <p className={styles.emptyText}>{description}</p>
    </div>
  );
}


export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

