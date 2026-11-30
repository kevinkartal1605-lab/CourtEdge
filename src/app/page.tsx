import { redirect } from "next/navigation";

// CourtEdge läuft nur noch als Analyse-Lab. Das frühere Dashboard (Prognosen,
// Live, Scheine, Quoten) gibt es in CourtVision; hier wird nichts mehr geladen.
export default function HomePage() {
  redirect("/edge-lab");
}
