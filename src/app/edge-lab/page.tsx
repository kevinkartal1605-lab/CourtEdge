import Link from "next/link";
import HighConfidencePicks from "./HighConfidencePicks";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function EdgeLabPage() {
  return (
    <main style={{ minHeight: "100vh", background: "#080d12", color: "#eef4f1", padding: "14px 12px", fontFamily: "Arial,sans-serif" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <Link href="/" style={{ color: "#91cfa9", textDecoration: "none", fontSize: 12 }}>← CourtEdge</Link>
          <span style={{ color: "#83d5a0", fontSize: 10, fontWeight: 800, letterSpacing: 1.2 }}>INDEPENDENT NBA ANALYST</span>
        </div>
        <HighConfidencePicks />
      </div>
    </main>
  );
}
