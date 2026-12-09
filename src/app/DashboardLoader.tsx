"use client";

import { useEffect, useState } from "react";
import CourtVisionDashboard from "@/components/courtvision/CourtVisionDashboard";
import type { DashboardData } from "@/lib/nba/types";

/** Lädt die Dashboard-Daten im Browser über /api/dashboard und zeigt dann das CourtVision-Dashboard. */
export default function DashboardLoader() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/dashboard", { cache: "no-store" })
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error ?? "NBA-Daten konnten nicht geladen werden.");
        setData(json as DashboardData);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "NBA-Daten konnten nicht geladen werden."));
  }, []);

  if (data) return <CourtVisionDashboard data={data} />;

  return (
    <main style={{ minHeight: "100vh", background: "#080d12", color: "#eef4f1", display: "grid", placeItems: "center", padding: 24, fontFamily: "Arial,sans-serif", textAlign: "center" }}>
      <p style={{ color: error ? "#f0b45c" : "#91cfa9" }}>{error || "Lade NBA-Daten …"}</p>
    </main>
  );
}
