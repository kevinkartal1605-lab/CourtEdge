import type { Metadata } from "next";
import KombiVideoPage from "./KombiVideoPage";

export const metadata: Metadata = { title: "Kombi-Video | CourtEdge" };

/** Öffnet sich beim Antippen der Benachrichtigung „Dein Kombi-Video ist fertig“. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <KombiVideoPage id={id} />;
}
