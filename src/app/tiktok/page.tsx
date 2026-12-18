import type { Metadata } from "next";
import TikTokVideo from "./TikTokVideo";

export const metadata: Metadata = { title: "TikTok-Video | CourtEdge" };

export default function TikTokPage() {
  return <TikTokVideo />;
}
