import type { Metadata } from "next";
import AnalyseDashboard from "./AnalyseDashboard";

export const metadata: Metadata = { title: "Analyse | CourtEdge" };

export default function AnalysePage() {
  return <AnalyseDashboard />;
}
