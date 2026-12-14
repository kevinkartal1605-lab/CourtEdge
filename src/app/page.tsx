import RefreshBanner from "@/components/sport/RefreshBanner";
import DashboardLoader from "./DashboardLoader";

// CourtEdge = Test-Kopie von CourtVision. Die Daten kommen über /api/dashboard
// (auf Cloudflare aus dem KV-Speicher, den die GitHub Action "ESPN-Daten" füllt).
export default function HomePage() {
  return (
    <>
      <RefreshBanner sport="nba" />
      <DashboardLoader />
    </>
  );
}
