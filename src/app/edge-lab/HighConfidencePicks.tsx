"use client";

import { useEffect, useState } from "react";

type Pick = {
  id:string; kind?:"player"|"team"|"game"; marketLabel?:string; player?:string; team?:string; opponent?:string;
  homeTeam?:string; awayTeam?:string; selection?:string; side?:"OVER"|"UNDER"; line:number|null;
  probability:number; projection:number; odds:number; bookmaker:string; sample?:number;
  seasonAverage?:number; recentAverage?:number; minutes?:number; period:string; ageSeconds?:number|null;
};
type Payload={mode?:"model"|"odds";notice?:string;generatedAt?:string;cacheMinutes?:number;creditsRemaining?:number|null;threshold?:number;picks?:Pick[];bestCandidate?:Pick|null;method?:string;error?:string;diagnostics?:{games:number;rosterPlayers:number;projections:number;oddsRows:number;gameOddsEvents:number;gameMarkets:number;teamTotalRows:number;pointsMarketRows:number;allowedBookRows:number;matchedPlayers:number;rowsWithSample:number;rowsWithPrice:number;rowsAtOrAboveThreshold:number;bookmakers:string[]}};

const fmt=(n:number)=>n.toLocaleString("de-DE",{maximumFractionDigits:1});
const oddsFmt=(n:number)=>n.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2});
const PENDING_KEY = "courtedge-pending-slip-picks-v1";
// Analyse kostet ParlayAPI-Credits: letztes Ergebnis auf dem Gerät merken
const RESULT_KEY = "courtedge-analysis-result-v1";

export default function HighConfidencePicks(){
  const [data,setData]=useState<Payload|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [addedIds,setAddedIds]=useState<string[]>([]);
  // Sortierung: nach Wahrscheinlichkeit oder nach Value (EV = Chance × Quote − 1)
  const [sortBy,setSortBy]=useState<"probability"|"value">("value");
  const evOf=(p:Pick)=>p.odds>0?p.probability/100*p.odds-1:p.probability/100-1;
  const sortedPicks=data?.picks?[...data.picks].sort((a,b)=>sortBy==="value"?evOf(b)-evOf(a):b.probability-a.probability):undefined;
  async function load(){
    setLoading(true);setError("");
    try{
      const response=await fetch("/api/analysis-picks",{cache:"no-store",signal:AbortSignal.timeout(90000)});
      const json=await response.json();
      if(!response.ok)throw new Error(json.error??"Analyse konnte nicht geladen werden.");
      setData(json);
      try{window.localStorage.setItem(RESULT_KEY,JSON.stringify({savedAt:Date.now(),data:json}));}catch{}
    }catch(e){setError(e instanceof DOMException && e.name==="TimeoutError" ? "Die Analyse dauert zu lange. Bitte erneut versuchen." : e instanceof Error?e.message:"Analyse fehlgeschlagen.");}
    finally{setLoading(false);}
  }
  // Beim Öffnen nur die letzte Analyse zeigen, keine neue Abfrage
  useEffect(()=>{
    try{
      const raw=window.localStorage.getItem(RESULT_KEY);
      if(!raw)return;
      const parsed=JSON.parse(raw) as {savedAt:number;data:Payload};
      // Letzte Analyse bleibt sichtbar, bis du sie neu startest
      setData(parsed.data);
    }catch{}
  },[]);
  function addToSlip(p: Pick) {
    try {
      const raw = window.localStorage.getItem(PENDING_KEY);
      const pending = raw ? JSON.parse(raw) as Array<Record<string, unknown>> : [];
      if (pending.some((item) => item.id === p.id)) {
        setAddedIds((current) => current.includes(p.id) ? current : [...current, p.id]);
        return;
      }
      const gameLabel = p.homeTeam && p.awayTeam ? `${p.awayTeam} @ ${p.homeTeam}` : p.team && p.opponent ? `${p.team} vs. ${p.opponent}` : p.team ?? p.opponent ?? "NBA";
      const market = p.marketLabel === "Sieger" ? "WINNER"
        : p.marketLabel?.toLowerCase().includes("handicap") ? "HANDICAP"
        : p.marketLabel === "Gesamtpunkte" || p.marketLabel === "Alternative Gesamtpunkte" ? "TOTAL"
        : p.marketLabel === "Team-Punkte" ? "TEAM"
        : p.marketLabel === "Double-Double" ? "DD" : "PTS";
      const direction = market === "WINNER" ? "SIEG" : market === "HANDICAP" ? "HANDICAP" : market === "DD" ? "OVER" : (p.selection ?? p.side ?? "OVER").toUpperCase();
      const idParts = p.id.split("|");
      const gameId = idParts[0] || p.id;
      pending.push({
        id: p.id, gameId, gameLabel,
        type: market === "WINNER" || market === "HANDICAP" || market === "TOTAL" ? "Gesamtpunkte" : market === "TEAM" ? "Team" : "Spieler",
        market, marketLabel: p.marketLabel ?? "NBA-Markt",
        name: p.player ?? p.team ?? p.selection ?? "NBA-Tipp",
        value: p.projection ?? 0, line: p.line ?? 0, direction,
        quality: p.probability >= 80 ? "high" : p.probability >= 70 ? "medium" : "low",
        // Modellwahrscheinlichkeit ist keine historische Trefferquote; die echte Quote berechnet der Schein aus den letzten Spielen
        odds: p.odds > 0 ? p.odds : undefined, bookmaker: p.odds > 0 ? p.bookmaker : undefined,
        probability: p.probability, selection: p.selection, period: p.period ?? "FULL",
      });
      window.localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      setAddedIds((current) => [...current, p.id]);
    } catch (err) {
      console.error("Tipp konnte nicht vorgemerkt werden:", err);
      setError("Der Tipp konnte nicht zum Schein hinzugefügt werden.");
    }
  }
  return <section style={{margin:"14px 0",padding:14,background:"#101a1e",border:"1px solid #315443",borderRadius:13,color:"#eef4f1"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
      <div><div style={{color:"#83d5a0",fontSize:10,fontWeight:800,letterSpacing:1.3}}>COURTEDGE · EIGENSTÄNDIGE MODELLANALYSE</div><h2 style={{fontSize:21,margin:"5px 0"}}>Alle analysierten Tipps</h2><div style={{fontSize:11,color:"#9eafa7"}}>Sieger · Handicap · Gesamtpunkte · Team-Punkte · Spieler-Punkte · Bet365 & betano</div></div>
      <button onClick={()=>void load()} disabled={loading} style={{border:0,borderRadius:8,padding:"9px 12px",background:"#83d5a0",color:"#07110c",fontWeight:800}}>{loading?"Analysiert …":data?"Neu analysieren":"Analyse starten"}</button>
    </div>
    {!loading&&!data&&!error&&<p style={{fontSize:12,color:"#aab8b0"}}>Die Analyse startet nur auf Knopfdruck, weil jede Abfrage ParlayAPI-Credits kostet. Die letzte Analyse bleibt gespeichert, bis du sie neu startest.</p>}
    {loading&&!data&&<p style={{fontSize:12,color:"#aab8b0"}}>Spiele, Spielerwerte und verfügbare Punkte-Linien werden analysiert …</p>}
    {error&&<p style={{fontSize:12,color:"#e6c98a"}}>{error}</p>}
    {data?.mode==="model"&&<div style={{marginTop:10,padding:"9px 11px",borderRadius:9,background:"#19180f",border:"1px solid #665b36",fontSize:12,color:"#e5c879",lineHeight:1.5}}>
      <strong>Eigene Linien</strong> · {data.notice??"Ohne Buchmacher-Quoten."} Die Linien gibt's bei Betano meist als Spieler-Punkte (z. B. 15+), Team-Punkte oder Alternative Gesamtpunkte.
    </div>}
    {!loading&&data&&data.picks?.length===0&&<div style={{marginTop:12,padding:12,borderRadius:9,background:"#0b1317",fontSize:13}}>
      Es wurden aktuell keine auswertbaren Tipps mit verfügbaren Quoten gefunden. Die Diagnose darunter zeigt, an welcher Stelle Daten fehlen.
      {data.bestCandidate&&<div style={{marginTop:12,padding:11,border:"1px solid #665b36",borderRadius:9,background:"#19180f"}}>
        <div style={{fontSize:10,fontWeight:800,letterSpacing:1,color:"#e5c879"}}>STÄRKSTER KANDIDAT · NOCH KEIN QUALIFIZIERTER TIPP</div>
        <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",marginTop:7}}>
          <div><strong>{data.bestCandidate.player??data.bestCandidate.team??data.bestCandidate.selection}</strong><div style={{fontSize:11,color:"#a9aaa0",marginTop:3}}>{data.bestCandidate.homeTeam&&data.bestCandidate.awayTeam?data.bestCandidate.awayTeam+" @ "+data.bestCandidate.homeTeam:data.bestCandidate.team??data.bestCandidate.opponent??""}</div></div>
          <strong style={{fontSize:18,color:"#e5c879"}}>{fmt(data.bestCandidate.probability)} %</strong>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:8,fontSize:12}}>
          <span>{data.bestCandidate.marketLabel} · {data.bestCandidate.selection??data.bestCandidate.side} {data.bestCandidate.line!==null?fmt(data.bestCandidate.line):""}</span>
          <span>{data.bestCandidate.odds>0?`${oddsFmt(data.bestCandidate.odds)} · ${data.bestCandidate.bookmaker}`:"Quote bei Betano prüfen"}</span>
        </div>
        <div style={{fontSize:10,color:"#a9aaa0",marginTop:7}}>Dieser Kandidat liegt unter der Mindestgrenze und wird ausdrücklich nicht als Tipp empfohlen.</div>
      </div>}
      {data.diagnostics&&<div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:7,marginTop:12}}>
        {[[ "Spiele",data.diagnostics.games ],[ "Spieler im Kader",data.diagnostics.rosterPlayers ],[ "Spieler-Prognosen",data.diagnostics.projections ],[ "Spielquoten-Events",data.diagnostics.gameOddsEvents ],[ "Spielmärkte analysiert",data.diagnostics.gameMarkets ],[ "Team-Punkte-Linien",data.diagnostics.teamTotalRows ],[ "Spieler-Punkte-Linien",data.diagnostics.pointsMarketRows ],[ "Bet365/betano-Linien",data.diagnostics.allowedBookRows ],[ "Spieler zugeordnet",data.diagnostics.matchedPlayers ],[ "Ausreichende Stichprobe",data.diagnostics.rowsWithSample ],[ "Mit Quote",data.diagnostics.rowsWithPrice ],[ "Über 80 %",data.diagnostics.rowsAtOrAboveThreshold ]].map(([label,value])=><div key={label} style={{padding:7,background:"#14211b",borderRadius:7}}><div style={{fontSize:9,color:"#9eafa7"}}>{label}</div><strong style={{fontSize:13}}>{value}</strong></div>)}
        <div style={{gridColumn:"1 / -1",fontSize:10,color:"#9eafa7"}}>Gefundene Buchmacher: {data.diagnostics.bookmakers.join(", ")||"keine"}</div>
      </div>}
    </div>}
    {!!data?.picks?.length&&<div style={{display:"flex",gap:6,marginTop:12,alignItems:"center",flexWrap:"wrap"}}>
      <span style={{fontSize:11,color:"#9eafa7"}}>Sortieren:</span>
      {([["value","Value (EV)"],["probability","Wahrscheinlichkeit"]] as const).map(([key,label])=><button key={key} type="button" onClick={()=>setSortBy(key)} style={{padding:"5px 10px",borderRadius:999,border:sortBy===key?"1px solid #83d5a0":"1px solid #2a4236",background:sortBy===key?"#83d5a0":"#14211b",color:sortBy===key?"#07110c":"#cfe3d9",fontWeight:800,fontSize:12,cursor:"pointer"}}>{label}</button>)}
    </div>}
    {sortedPicks?.map(p=><article key={p.id} style={{marginTop:10,padding:12,borderRadius:10,background:"#0b1317",border:p.probability>=80?"1px solid #315b43":p.probability>=70?"1px solid #665b36":"1px solid #633d3d"}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"start"}}>
        <div><div style={{fontSize:10,color:"#83d5a0",fontWeight:800}}>{p.marketLabel??"NBA-Markt"}</div><strong style={{fontSize:14}}>{p.player??p.team??p.selection}</strong><div style={{fontSize:11,color:"#9eafa7",marginTop:3}}>{p.homeTeam&&p.awayTeam?p.awayTeam+" @ "+p.homeTeam:p.team&&p.opponent?p.team+" · "+p.opponent:""}</div></div>
        <div style={{textAlign:"right"}}><strong style={{fontSize:18,color:p.probability>=80?"#83d5a0":p.probability>=70?"#e5c879":"#e59a9a"}}>{fmt(p.probability)} %</strong><div style={{fontSize:9,fontWeight:800,color:p.probability>=80?"#83d5a0":p.probability>=70?"#e5c879":"#e59a9a"}}>{p.probability>=80?"EMPFEHLUNG":p.probability>=70?"INTERESSANT":"RISIKANT"}</div></div>
      </div>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",marginTop:12}}>
        <div><div style={{fontSize:11,color:"#9eafa7"}}>{p.period==="FULL"?"Vollzeit":"Markt"} · {p.marketLabel}</div><strong style={{fontSize:18}}>{p.odds===0&&p.kind==="player"&&p.line!==null?`${fmt(p.line+0.5)}+ Punkte`:`${p.selection??p.side??""} ${p.line!==null?fmt(p.line):""}`}</strong></div>
        {p.odds>0
          ?<div style={{textAlign:"right"}}><div style={{fontSize:10,color:"#9eafa7"}}>Quote · {p.bookmaker}</div><strong style={{fontSize:17,color:"#83d5a0"}}>{oddsFmt(p.odds)}</strong>
            <div style={{marginTop:4,display:"inline-block",fontSize:11,fontWeight:800,padding:"2px 7px",borderRadius:5,background:evOf(p)>=0?"#14532d":"#450a0a",color:evOf(p)>=0?"#86efac":"#fca5a5"}}>EV {evOf(p)>=0?"+":""}{Math.round(evOf(p)*100)} %</div>
            <div style={{fontSize:10,color:"#9eafa7",marginTop:3}}>faire Quote {p.probability>0?oddsFmt(100/p.probability):"–"}</div>
          </div>
          :<div style={{textAlign:"right"}}><div style={{fontSize:10,color:"#9eafa7"}}>Quote</div><strong style={{fontSize:12,color:"#e5c879"}}>bei Betano prüfen</strong>
            <div style={{fontSize:10,color:"#9eafa7",marginTop:3}}>lohnt ab {p.probability>0?oddsFmt(100/p.probability):"–"}</div>
          </div>}
      </div>
      <button type="button" onClick={()=>addToSlip(p)} disabled={addedIds.includes(p.id)} aria-label="Tipp zum Wettschein hinzufügen" style={{marginTop:11,width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:8,padding:"10px 12px",borderRadius:8,border:"1px solid #d58a45",background:addedIds.includes(p.id)?"#244b35":"linear-gradient(145deg,#e99a45,#c8752d)",color:"#fff",fontWeight:900,fontSize:13,cursor:addedIds.includes(p.id)?"default":"pointer",opacity:addedIds.includes(p.id)?.85:1}}>{addedIds.includes(p.id)?"✓ Im Schein vorgemerkt":"＋ Zum Schein hinzufügen"}</button>
      <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:6,marginTop:11}}>
        {[["Modell-Prognose",fmt(p.projection)],...(p.kind==="player"?[["Saison",fmt(p.seasonAverage??0)],["Letzte 10",fmt(p.recentAverage??0)],["Stichprobe",String(p.sample??0)]]:[])].map(([label,value])=><div key={label} style={{background:"#14211b",padding:7,borderRadius:7}}><div style={{fontSize:9,color:"#9eafa7"}}>{label}</div><strong style={{fontSize:12}}>{value}</strong></div>)}
      </div>
      {p.kind==="player"&&<div style={{fontSize:10,color:"#9eafa7",marginTop:8}}>Erwartete Minuten: {fmt(p.minutes??0)} · {p.odds>0?"Quote und Linie laut Quotenfeed":"Linie aus eigener Prognose"}</div>}
    </article>)}
    {data?.method&&<p style={{fontSize:10,lineHeight:1.5,color:"#899b92",marginTop:12}}>Modell: {data.method} Ab 80 % = Empfehlung, 70–79,9 % = interessant, unter 70 % = riskant. EV = Wahrscheinlichkeit × Quote − 1: positiv heißt, die Quote ist höher als die faire Quote (100 ÷ Wahrscheinlichkeit). Die Wahrscheinlichkeiten sind unkalibrierte statistische Schätzungen, keine Garantie. Bitte Trefferquote durch Backtesting prüfen.</p>}
    {data?.generatedAt&&<div style={{fontSize:9,color:"#71847a",marginTop:5}}>Stand: {new Date(data.generatedAt).toLocaleString("de-DE")}{typeof data.creditsRemaining==="number"?` · noch ${data.creditsRemaining} ParlayAPI-Credits`:""}{data.cacheMinutes?` · Quoten bis zu ${data.cacheMinutes} Min. zwischengespeichert`:""}</div>}
  </section>;
}
