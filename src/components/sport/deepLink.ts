"use client";

import { useEffect, useState } from "react";

/** Link aus den Favoriten (?player=… / ?team=…) einmal auslesen und aus der Adresse entfernen */
export function useDeepLink() {
  const [link, setLink] = useState<{ player?: string; team?: string; name?: string } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const player = q.get("player") ?? undefined;
    const team = q.get("team") ?? undefined;
    if (!player && !team) return;
    setLink({ player, team, name: q.get("name") ?? undefined });
    try { window.history.replaceState(window.history.state, "", window.location.pathname); } catch { /* egal */ }
  }, []);
  return link;
}
