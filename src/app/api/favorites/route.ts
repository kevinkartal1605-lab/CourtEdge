import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

export const dynamic = "force-dynamic";

/** Favoriten + Push-Schlüssel eines Geräts beim Server ablegen (für die Benachrichtigungen) */
export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { device?: string; token?: string | null; favorites?: unknown[] } | null;
  if (!body?.device || !/^[a-f0-9]{24}$/.test(body.device) || !Array.isArray(body.favorites) || body.favorites.length > 200) {
    return NextResponse.json({ error: "Ungültig" }, { status: 400 });
  }
  const token = typeof body.token === "string" && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/.test(body.token) ? body.token : null;
  const store = await getDataStore();
  if (!store) return NextResponse.json({ ok: false });
  await store.put(`fav:${body.device}`, JSON.stringify({ token, favorites: body.favorites, updatedAt: Date.now() }));
  // Liste aller Geräte (nur schreiben, wenn das Gerät neu ist)
  const index = ((await store.get("fav-index", "json").catch(() => null)) as string[] | null) ?? [];
  if (!index.includes(body.device)) await store.put("fav-index", JSON.stringify([...index, body.device].slice(-50)));
  return NextResponse.json({ ok: true, push: Boolean(token) });
}
