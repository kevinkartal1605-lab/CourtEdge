"use client";

/**
 * „Schein-Screenshot einfügen“: Wette woanders (z. B. Betano) gespielt → Screenshot rein,
 * die Tipps landen automatisch mit Quote im Kombi-Builder.
 */
import { useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import type { DashboardData } from "@/lib/nba/types";
import type { Pick } from "@/lib/nba/picks";
import { rateItems, itemKey, type Item } from "@/lib/analyse/nba";
import { toChunks } from "@/lib/analyse/image";

type Found = { stake: number; totalOdds: number; items: Item[] };

export default function SlipScreenshot({ data, onAdd, onStake }: {
  data: DashboardData;
  onAdd: (pick: Pick, odds?: number) => void;
  onStake?: (stake: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const read = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    const found: Found = { stake: 0, totalOdds: 0, items: [] };
    const seen = new Set<string>();
    const problems: string[] = [];
    try {
      for (const file of [...files].slice(0, 4)) {
        let parts: string[] = [];
        try { parts = await toChunks(file); } catch { problems.push("Bild ließ sich nicht öffnen"); continue; }
        for (const image of parts) {
          const res = await fetch("/api/analyse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, mode: "slip" }) }).catch(() => null);
          const d = res ? await res.json().catch(() => ({})) : {};
          if (!res?.ok) { problems.push(d?.error ?? "Bild konnte nicht gelesen werden"); if (res?.status === 429) break; continue; }
          if (d.stake > 0) found.stake = d.stake;
          if (d.totalOdds > 1 && d.totalOdds < 1000) found.totalOdds = d.totalOdds;
          if (d.sport && d.sport !== "basketball") problems.push("Tipps anderer Sportarten bitte im jeweiligen Bereich einfügen");
          for (const i of (d.items ?? []) as Item[]) {
            const k = `${itemKey(i)}|${i.lines.map((l) => `${l.kind}${l.value}`).join(",")}`;
            if (seen.has(k)) continue; // Überlappung zwischen Bildteilen
            seen.add(k);
            found.items.push({ ...i, match: i.match || undefined });
          }
        }
      }
      // Bet Builder ohne Einzelquoten: Quote 0 → Modell rechnet ohne Quote
      const items = found.items.map((i) => ({ ...i, lines: i.lines.map((l) => ({ ...l, odds: l.odds > 1 ? l.odds : 1.01 })) }));
      const { rows, missing } = rateItems(items, data);
      const uniq = rows.filter((r, i) => rows.findIndex((x) => x.pick.id === r.pick.id) === i);
      // Bet Builder: keine Einzelquoten → Gesamtquote gleichmäßig verteilen, sodass das Produkt wieder die Gesamtquote ergibt
      // (z. B. 4,545 bei 3 Tipps → je 1,66; 1,66 × 1,66 × 1,66 = 4,545)
      const withOdds = uniq.filter((r) => r.odds > 1.01);
      const without = uniq.filter((r) => !(r.odds > 1.01));
      const known = withOdds.reduce((x, r) => x * r.odds, 1);
      const share = found.totalOdds > 1 && without.length && found.totalOdds / known > 1
        ? Math.round(Math.pow(found.totalOdds / known, 1 / without.length) * 1000) / 1000 : undefined;
      const done = new Set<string>();
      for (const r of uniq) {
        done.add(r.pick.id);
        const odds = r.odds > 1.01 ? r.odds : share;
        onAdd({ ...r.pick, odds }, odds);
      }
      if (found.stake > 0) onStake?.(found.stake);
      const parts: string[] = [];
      if (done.size) parts.push(`${done.size} ${done.size === 1 ? "Tipp" : "Tipps"} übernommen${found.totalOdds > 1 ? ` · Gesamtquote laut Schein ${found.totalOdds.toFixed(2).replace(".", ",")}${share ? ` (je Tipp ${share.toFixed(2).replace(".", ",")})` : ""}` : ""}${found.stake > 0 ? ` · Einsatz ${found.stake.toLocaleString("de-DE")} €` : ""}`);
      if (missing.length) parts.push(`Nicht gefunden: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " …" : ""}`);
      if (!found.items.length) parts.push("Auf dem Bild wurden keine Tipps erkannt.");
      parts.push(...Array.from(new Set(problems)));
      setMsg({ ok: done.size > 0, text: parts.join("\n") });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => read(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "13px 14px", borderRadius: 14, border: "1px dashed rgba(232,179,57,.55)", background: "rgba(232,179,57,.08)", color: "#e8b339", fontWeight: 800, fontSize: 16, cursor: busy ? "wait" : "pointer" }}>
        {busy ? <Loader2 size={19} className="spin" style={{ animation: "spin 1s linear infinite" }} /> : <Camera size={19} />}
        {busy ? "Lese Schein … (ca. 20 Sekunden)" : "Schein-Screenshot einfügen"}
      </button>
      {!msg && !busy && <span style={{ fontSize: 12, color: "#a59c90", textAlign: "center" }}>Woanders gespielt? Screenshot vom Wettschein rein – die Tipps landen mit Quote hier.</span>}
      {msg && <div style={{ whiteSpace: "pre-line", fontSize: 13, color: msg.ok ? "#4fca83" : "#e8b339", padding: "8px 10px", border: "1px solid #322a1e", borderRadius: 10 }}>{msg.text}</div>}
    </div>
  );
}
