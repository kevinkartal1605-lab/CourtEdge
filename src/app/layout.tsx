import type { Metadata } from "next";
import "./globals.css";
import PushNotifications from "@/components/courtvision/PushNotifications";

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
      <body>{children}<div style={{ maxWidth: 760, margin: "0 auto", padding: "0 12px 16px" }}><PushNotifications /></div></body>
    </html>
  );
}
