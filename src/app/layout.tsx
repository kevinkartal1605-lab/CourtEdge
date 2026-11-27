import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CourtVision NBA | Analyse-Dashboard",
  description:
    "NBA-Analyse-Dashboard mit deutlich gekennzeichneten Demo-Prognosen, Spielerprojektionen und Auswertungsbereich.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
