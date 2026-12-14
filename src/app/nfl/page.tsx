import RefreshBanner from "@/components/sport/RefreshBanner";
import type { Metadata } from "next";
import NflDashboard from "./NflDashboard";

export const metadata: Metadata = { title: "NFL | CourtEdge" };

export default function NflPage() {
  return (
    <>
      <RefreshBanner sport="nfl" />
      <NflDashboard />
    </>
  );
}
