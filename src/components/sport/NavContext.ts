"use client";

import { createContext, useContext } from "react";

/** Profile öffnen von überall (Spielkarten, Torschützen-Prognose …) */
export const SportNavContext = createContext<{ openPlayer?: (id: string) => void; openTeam?: (id: string) => void }>({});
export const useSportNav = () => useContext(SportNavContext);
