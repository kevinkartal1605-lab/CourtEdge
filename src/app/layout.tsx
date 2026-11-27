import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CourtEdge NBA | Analyse-Dashboard",
  description:
    "CourtEdge NBA – unabhängiges Analyse-Dashboard mit Spielerprojektionen, Spielprognosen und Auswertungen.",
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
