import type { Metadata } from "next";
import HockeyDashboard from "./HockeyDashboard";

export const metadata: Metadata = { title: "Eishockey | CourtEdge" };

export default function EishockeyPage() {
  return <HockeyDashboard />;
}
