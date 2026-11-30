import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CourtEdge NBA",
    short_name: "CourtEdge",
    description: "NBA-Analyse und Tipps mit Wahrscheinlichkeiten.",
    start_url: "/edge-lab",
    scope: "/",
    display: "standalone",
    background_color: "#080d12",
    theme_color: "#080d12",
    lang: "de",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    ]
  };
}
