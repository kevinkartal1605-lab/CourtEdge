import type { Metadata } from "next";
import FavoritesDashboard from "./FavoritesDashboard";

export const metadata: Metadata = { title: "Favoriten | CourtEdge" };

export default function FavoritenPage() {
  return <FavoritesDashboard />;
}
