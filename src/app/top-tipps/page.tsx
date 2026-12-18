import type { Metadata } from "next";
import TopTipsDashboard from "./TopTipsDashboard";

export const metadata: Metadata = { title: "Top-Tipps | CourtEdge" };

export default function TopTippsPage() {
  return <TopTipsDashboard />;
}
