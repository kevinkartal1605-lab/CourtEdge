"use client";

import { useEffect, useState } from "react";
import type { AthleteBio } from "@/app/api/athlete/route";

const C = { card: "#180b0c", soft: "#201012", border: "#322a1e", text: "#f5f2ee", muted: "#a59c90", gold: "#e8b339", loss: "#e5574f" };

const STATUS: Record<string, string> = { "Day-To-Day": "Fraglich (täglich)", Out: "Fällt aus", Questionable: "Fraglich", Doubtful: "Unwahrscheinlich", Probable: "Wahrscheinlich dabei", "Injured Reserve": "Verletzt (IR)", Suspension: "Gesperrt" };
const POS: Record<string, string> = { Guard: "Guard", Forward: "Forward", Center: "Center", Goalkeeper: "Torwart", Defender: "Verteidiger", Midfielder: "Mittelfeld", Defense: "Verteidiger", "Left Wing": "Linker Flügel", "Right Wing": "Rechter Flügel" };

/** Steckbrief: Alter, Größe, Gewicht, Nummer, Herkunft … (lädt beim Öffnen des Profils) */
export default function AthleteBioCard({ sport, id, league }: { sport: "nba" | "nhl" | "nfl" | "soccer"; id: string; league?: string }) {
  const [bio, setBio] = useState<AthleteBio | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setBio(null); setFailed(false);
    fetch(`/api/athlete?sport=${sport}&id=${id}${league ? `&league=${encodeURIComponent(league)}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b) => { if (alive) setBio(b); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [sport, id, league]);
  if (failed) return null;
  if (!bio) return <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, color: C.muted, fontSize: 13 }}>Steckbrief lädt …</div>;
  const rows: [string, string][] = [];
  if (bio.age) rows.push(["Alter", `${bio.age} Jahre`]);
  if (bio.heightCm) rows.push(["Größe", `${(bio.heightCm / 100).toLocaleString("de-DE", { minimumFractionDigits: 2 })} m`]);
  if (bio.weightKg) rows.push(["Gewicht", `${bio.weightKg} kg`]);
  if (bio.jersey) rows.push(["Nummer", bio.jersey]);
  if (bio.position) rows.push(["Position", POS[bio.position] ?? bio.position]);
  if (bio.hand) rows.push(["Schusshand", bio.hand === "Left" ? "Links" : bio.hand === "Right" ? "Rechts" : bio.hand]);
  if (bio.birthDate) rows.push(["Geboren", bio.birthDate.replace(/\//g, ".")]);
  if (bio.birthPlace) rows.push(["Herkunft", bio.birthPlace]);
  if (bio.experience) rows.push(["Erfahrung", bio.experience.replace(/(\d+)(st|nd|rd|th) Season/, "$1. Saison")]);
  if (bio.draft) rows.push(["Draft", bio.draft.replace("Rd", "Runde").replace("Pk", "Pick")]);
  if (bio.college) rows.push(["College", bio.college]);
  if (!rows.length && !bio.injury) return null;
  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 }}>
      <div style={{ fontSize: 11, letterSpacing: 3, textTransform: "uppercase", color: C.loss, fontWeight: 800 }}>Steckbrief</div>
      {bio.injury && (
        <div style={{ marginTop: 10, background: "#3a1414", border: `1px solid ${C.loss}`, borderRadius: 12, padding: "8px 12px" }}>
          <b style={{ color: C.loss }}>🚑 {STATUS[bio.injury.status] ?? bio.injury.status}</b>
          {bio.injury.comment && <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{bio.injury.comment}</div>}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6, marginTop: 10 }}>
        {rows.map(([l, v]) => (
          <div key={l} style={{ background: C.soft, borderRadius: 10, padding: "8px 10px", minWidth: 0 }}>
            <div style={{ fontSize: 11, color: C.muted }}>{l}</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
