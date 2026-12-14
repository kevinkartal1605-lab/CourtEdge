import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/cloudflare-store";

export const dynamic = "force-dynamic";

/** Favoriten eines Geräts beim Server ablegen – damit Benachrichtigungen wissen, worauf sie achten sollen */
export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { device?: string; favorites?: unknown[] } | null;
  if (!body?.device || !/^[a-f0-9]{24}$/.test(body.device) || !Array.isArray(body.favorites) || body.favorites.length > 200) {
    return NextResponse.json({ error: "Ungültig" }, { status: 400 });
  }
  const store = await getDataStore();
  if (!store) return NextResponse.json({ ok: false });
  await store.put(`fav:${body.device}`, JSON.stringify(body.favorites));
  return NextResponse.json({ ok: true });
}
