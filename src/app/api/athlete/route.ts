import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

export const dynamic = "force-dynamic";

/** Steckbrief eines Spielers (Alter, Größe, Gewicht …) von ESPN – 24 Std. im KV gemerkt */
const PATHS: Record<string, string> = {
  nba: "basketball/nba",
  nhl: "hockey/nhl",
  nfl: "football/nfl",
};

export type AthleteBio = {
  age?: number;
  birthDate?: string;
  heightCm?: number;
  weightKg?: number;
  jersey?: string;
  position?: string;
  birthPlace?: string;
  experience?: string;
  draft?: string;
  college?: string;
  hand?: string;
  injury?: { status: string; comment?: string };
};

function heightCm(raw?: string): number | undefined {
  if (!raw) return undefined;
  const ft = raw.match(/(\d+)'\s*(\d+)?/);
  if (ft) return Math.round((Number(ft[1]) * 12 + Number(ft[2] ?? 0)) * 2.54);
  const m = raw.match(/(\d[.,]\d+)\s*m/);
  if (m) return Math.round(Number(m[1].replace(",", ".")) * 100);
  const cm = raw.match(/(\d+)\s*cm/);
  return cm ? Number(cm[1]) : undefined;
}
function weightKg(raw?: string): number | undefined {
  if (!raw) return undefined;
  const lbs = raw.match(/(\d+)\s*lbs/);
  if (lbs) return Math.round(Number(lbs[1]) * 0.4536);
  const kg = raw.match(/(\d+)\s*kg/);
  return kg ? Number(kg[1]) : undefined;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sport = url.searchParams.get("sport") ?? "";
  const id = url.searchParams.get("id") ?? "";
  const league = url.searchParams.get("league") ?? "";
  if (!/^\d{1,12}$/.test(id)) return NextResponse.json({ error: "Ungültige ID" }, { status: 400 });
  const path = sport === "soccer" ? (/^[a-z0-9._]{2,30}$/.test(league) ? `soccer/${league}` : "") : PATHS[sport];
  if (!path) return NextResponse.json({ error: "Unbekannte Sportart" }, { status: 400 });

  const store = await getDataStore();
  const key = `athlete:${path}:${id}`;
  if (store) {
    const cached = await store.get(key, "json").catch(() => null);
    if (cached) return NextResponse.json(cached);
  }
  try {
    const res = await fetch(`https://site.api.espn.com/apis/common/v3/sports/${path}/athletes/${id}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return NextResponse.json({ error: `ESPN ${res.status}` }, { status: 502 });
    const data: any = await res.json();
    const a = data?.athlete ?? {};
    const inj = Array.isArray(data?.injuries) ? data.injuries[0] : undefined;
    const bio: AthleteBio = {
      age: typeof a.age === "number" ? a.age : undefined,
      birthDate: a.displayDOB || undefined,
      heightCm: heightCm(a.displayHeight),
      weightKg: weightKg(a.displayWeight),
      jersey: a.displayJersey || (a.jersey ? `#${a.jersey}` : undefined),
      position: a?.position?.displayName || undefined,
      birthPlace: a.displayBirthPlace || [a?.birthPlace?.city, a?.birthPlace?.country].filter(Boolean).join(", ") || undefined,
      experience: a.displayExperience || undefined,
      draft: a.displayDraft || undefined,
      college: a?.college?.name || undefined,
      hand: a.displayHand || a?.hand?.displayValue || undefined,
      injury: inj?.status ? { status: String(inj.status), comment: inj.shortComment || undefined } : undefined,
    };
    if (store) await store.put(key, JSON.stringify(bio), { expirationTtl: 24 * 3600 }).catch(() => undefined);
    return NextResponse.json(bio);
  } catch {
    return NextResponse.json({ error: "Steckbrief nicht erreichbar" }, { status: 502 });
  }
}
