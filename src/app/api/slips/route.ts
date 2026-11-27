import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SavedSlip = { id: string; [key: string]: unknown };

function getConfig() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const syncToken = process.env.COURTVISION_SYNC_TOKEN;
  if (!supabaseUrl || !serviceKey || !syncToken) return null;
  return { supabaseUrl: supabaseUrl.replace(/\/$/, ""), serviceKey, syncToken };
}

function isAuthorized(request: Request, expected: string) {
  const supplied = request.headers.get("x-courtvision-sync-token") || "";
  return supplied.length > 0 && supplied === expected;
}

async function supabaseRequest(config: NonNullable<ReturnType<typeof getConfig>>, init?: RequestInit) {
  return fetch(`${config.supabaseUrl}/rest/v1/courtvision_saved_slips?id=eq.main`, {
    ...init,
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
}

export async function GET(request: Request) {
  const config = getConfig();
  if (!config) return NextResponse.json({ error: "Supabase oder COURTVISION_SYNC_TOKEN ist in Vercel nicht vollständig konfiguriert." }, { status: 503 });
  if (!isAuthorized(request, config.syncToken)) return NextResponse.json({ error: "Synchronisierungscode stimmt nicht." }, { status: 401 });
  try {
    const response = await supabaseRequest(config, { method: "GET", headers: { Accept: "application/json" } });
    if (!response.ok) {
      console.error("Supabase GET Fehler:", response.status, await response.text());
      return NextResponse.json({ error: "Cloud-Daten konnten nicht geladen werden." }, { status: 502 });
    }
    const rows = await response.json();
    const slips = Array.isArray(rows) && Array.isArray(rows[0]?.payload) ? rows[0].payload : [];
    return NextResponse.json({ slips });
  } catch (error) {
    console.error("CourtVision Cloud GET fehlgeschlagen:", error);
    return NextResponse.json({ error: "Verbindung zur Cloud fehlgeschlagen." }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const config = getConfig();
  if (!config) return NextResponse.json({ error: "Supabase oder COURTVISION_SYNC_TOKEN ist in Vercel nicht vollständig konfiguriert." }, { status: 503 });
  if (!isAuthorized(request, config.syncToken)) return NextResponse.json({ error: "Synchronisierungscode stimmt nicht." }, { status: 401 });
  try {
    const body = await request.json();
    if (!Array.isArray(body?.slips)) return NextResponse.json({ error: "Ungültige Wettschein-Daten." }, { status: 400 });
    const slips = body.slips as SavedSlip[];
    if (slips.length > 2000 || slips.some((slip) => !slip || typeof slip.id !== "string")) {
      return NextResponse.json({ error: "Wettschein-Daten sind ungültig oder zu umfangreich." }, { status: 400 });
    }
    const response = await supabaseRequest(config, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: "main", payload: slips, updated_at: new Date().toISOString() }),
    });
    if (!response.ok) {
      console.error("Supabase PUT Fehler:", response.status, await response.text());
      return NextResponse.json({ error: "Wettscheine konnten nicht in Supabase gespeichert werden." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, count: slips.length });
  } catch (error) {
    console.error("CourtVision Cloud PUT fehlgeschlagen:", error);
    return NextResponse.json({ error: "Speichern in der Cloud fehlgeschlagen." }, { status: 502 });
  }
}
