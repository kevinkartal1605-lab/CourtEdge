import type { Metadata } from "next";
import BbEuDashboard from "./BbEuDashboard";

export const metadata: Metadata = { title: "BB EU | CourtEdge" };

export default function BbEuPage() {
  return <BbEuDashboard />;
}
