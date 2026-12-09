import type { Metadata } from "next";
import { Bebas_Neue, Oswald } from "next/font/google";
import "./globals.css";

// Schriften im Superhelden-Kino-Stil, selbst gehostet über next/font.
const display = Bebas_Neue({ weight: "400", subsets: ["latin"], display: "swap", variable: "--cv-font-display" });
const body = Oswald({ subsets: ["latin"], display: "swap", variable: "--cv-font-body" });

export const metadata: Metadata = {
  title: "CourtEdge NBA | Test-Kopie von CourtVision",
  description:
    "NBA-Analyse-Dashboard mit deutlich gekennzeichneten Demo-Prognosen, Spielerprojektionen und Auswertungsbereich.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
