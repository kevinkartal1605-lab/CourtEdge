import RefreshBanner from "@/components/sport/RefreshBanner";
import type { Metadata } from "next";
import FootballDashboard from "./FootballDashboard";

export const metadata: Metadata = { title: "Fußball | CourtEdge" };

export default function FussballPage() {
  return (
    <>
      <RefreshBanner sport="soccer" />
      <FootballDashboard />
    </>
  );
}
