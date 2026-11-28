"use client";

import { useMemo, useState } from "react";

type ApiPack = { data?: any; credits?: string|null; remaining?: string|null; asOf?: string|null; nextOffset?: string|null; hasMore?: string|null; truncated?: string|null; degraded?: string|null };
type Result = { configured?:boolean; message?:string; error?:string; fetchedAt?:string; games?:ApiPack; props?:ApiPack; disclaimer?:string };
type PropRow = { event_id?:string; eventId?:string; player?:string; bookmaker?:string; market_key?:string; market?:string; outcome?:string; line?:number|null; price_decimal?:number|null; price_american?:number|null; last_update?:string; commence_time?:string; home_team?:string; away_team?:string };

function rowsFrom(value:any):PropRow[] {
  if (Array.isArray(value)) return value.flatMap(rowsFrom);
  if (!value || typeof value !== "object") return [];
  if (value.player || value.market_key) {
    if (Array.isArray(value.books)) return value.books.map((b:any)=>({...value,...b,bookmaker:b.bookmaker??b.key??b.title}));
    return [value];
  }
  for (const key of ["data","results","rows","props","items"]) if (value[key] !== undefined) {
    const found=rowsFrom(value[key]); if(found.length) return found;
  }
  return [];
}
function gameOddsRows(value:any):any[] {
 if(Array.isArray(value)) return value.flatMap(gameOddsRows);
 if(!value||typeof value!=="object") return [];
 if(Array.isArray(value.bookmakers)) return value.bookmakers.flatMap((b:any)=>(b.markets??[]).flatMap((m:any)=>(m.outcomes??[]).map((o:any)=>({event:value,bookmaker:b.title??b.key,market:m.key,outcome:o.name,line:o.point,price:o.price,updated:m.last_update??b.last_update}))));
 for(const key of ["data","events","results"]) if(value[key]!==undefined){const found=gameOddsRows(value[key]);if(found.length)return found;}
 return [];
}
function gameCount(value:any):number {
  if(Array.isArray(value)) return value.length;
  if(value && typeof value==="object") for(const key of ["data","events","results"]) if(value[key]!==undefined) return gameCount(value[key]);
  return 0;
}
const labels:Record<string,string>={player_points:"Punkte",player_rebounds:"Rebounds",player_assists:"Assists",player_threes:"Dreier",player_points_rebounds_assists:"PRA",player_points_rebounds:"Punkte + Rebounds",player_points_assists:"Punkte + Assists",player_rebounds_assists:"Rebounds + Assists",h2h:"Moneyline",spreads:"Handicap",totals:"Over/Under"};
const fmt=(v:any)=>typeof v==="number"?v.toLocaleString("de-DE",{maximumFractionDigits:2}):"–";

export default function OddsPanel(){
 const [loading,setLoading]=useState(false); const [result,setResult]=useState<Result|null>(null); const [market,setMarket]=useState("all");
 async function loadOdds(){setLoading(true);try{const r=await fetch("/api/odds",{cache:"no-store"});setResult(await r.json());}catch{setResult({error:"Verbindung zur Quoten-API fehlgeschlagen."});}finally{setLoading(false);}}
 const props=useMemo(()=>rowsFrom(result?.props?.data),[result]);
 const gameOdds=useMemo(()=>gameOddsRows(result?.games?.data),[result]);
 const filtered=useMemo(()=>props.filter(p=>market==="all"||p.market_key===market).sort((a,b)=>(a.player??"").localeCompare(b.player??"")),[props,market]);
 const markets=Array.from(new Set(props.map(p=>p.market_key).filter((m): m is string => Boolean(m))));
 const card:React.CSSProperties={background:"#111b20",border:"1px solid #315443",borderRadius:14,padding:18,margin:"22px 0",color:"#eef4f1"};
 return <section style={card}>
  <div style={{color:"#83d5a0",fontSize:11,fontWeight:800,letterSpacing:2}}>LIVE QUOTEN · PARLAYAPI</div>
  <h2 style={{margin:"8px 0"}}>Echte Buchmacher-Linien</h2>
  <p style={{color:"#a8b6b0",fontSize:13,lineHeight:1.5}}>Spielquoten und Spieler-Props mit konkreter Linie, Quote und Buchmacher. Daten werden direkt aus dem Anbieter-Feed angezeigt.</p>
  <button onClick={loadOdds} disabled={loading} style={{background:"#83d5a0",color:"#07110c",border:0,borderRadius:9,padding:"11px 16px",fontWeight:800,cursor:loading?"wait":"pointer"}}>{loading?"Quoten werden geladen …":"Live-Quoten aktualisieren"}</button>
  {result&&<div style={{marginTop:14,fontSize:13}}>
   {result.configured===false&&<p style={{color:"#e6c98a"}}>{result.message}</p>}
   {result.error&&<p style={{color:"#e6c98a"}}>API-Fehler: {result.error}</p>}
   {result.configured&&!result.error&&<>
    <p>Spiel-Datensätze: <b>{gameCount(result.games?.data)}</b> · Spieler-Props: <b>{props.length}</b></p>
    <p style={{color:"#a8b6b0"}}>Datenstand: {result.props?.asOf??result.fetchedAt??"nicht gemeldet"} · Props-Credits: {result.props?.credits??"Header nicht geliefert"} · Weitere Seiten: {result.props?.hasMore==="true"?"ja":"nein / nicht gemeldet"}</p>
    <h3 style={{marginTop:20}}>Spielquoten aus dem Buchmacher-Feed</h3>
    {gameOdds.length>0?<div style={{overflowX:"auto",marginTop:10}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:620,textAlign:"left"}}><thead><tr style={{color:"#9eafa7"}}>{["Spiel","Markt","Auswahl","Quote","Buchmacher"].map(x=><th key={x} style={{padding:8}}>{x}</th>)}</tr></thead><tbody>{gameOdds.slice(0,80).map((o:any,i:number)=><tr key={i} style={{borderTop:"1px solid #263b32"}}><td style={{padding:8}}>{o.event?.away_team} @ {o.event?.home_team}</td><td style={{padding:8}}>{labels[o.market]??o.market}</td><td style={{padding:8}}>{o.outcome}{o.line!==undefined&&o.line!==null?" ("+o.line+")":""}</td><td style={{padding:8,color:"#83d5a0",fontWeight:800}}>{fmt(o.price)}</td><td style={{padding:8}}>{o.bookmaker}</td></tr>)}</tbody></table></div>:<p style={{color:"#9eafa7"}}>Keine Spielquoten-Zeilen im aktuellen Feed erkannt.</p>}
    <h3 style={{marginTop:20}}>Spieler-Props mit echten Linien</h3>
    {props.length===0?<p style={{color:"#e6c98a"}}>Die Antwort enthält keine erkennbaren Spieler-Prop-Zeilen. Wir müssen dann das tatsächliche Antwortformat prüfen.</p>:<>
     <select value={market} onChange={e=>setMarket(e.target.value)} style={{background:"#18272c",color:"#fff",border:"1px solid #466357",borderRadius:8,padding:9,maxWidth:"100%"}}>
      <option value="all">Alle Märkte</option>{markets.map(m=><option key={m} value={m}>{labels[m]??m}</option>)}
     </select>
     <div style={{overflowX:"auto",marginTop:12}}>
      <table style={{width:"100%",borderCollapse:"collapse",minWidth:680,textAlign:"left"}}>
       <thead><tr style={{color:"#9eafa7",borderBottom:"1px solid #355047"}}>{["Spieler","Markt / Seite","Linie","Quote","Buchmacher","Aktualisiert"].map(x=><th key={x} style={{padding:"9px 7px"}}>{x}</th>)}</tr></thead>
       <tbody>{filtered.slice(0,100).map((p,i)=><tr key={i} style={{borderBottom:"1px solid #263b32"}}>
        <td style={{padding:"10px 7px",fontWeight:700}}>{p.player??"–"}<small style={{display:"block",color:"#8fa198"}}>{p.away_team&&p.home_team? p.away_team+" @ "+p.home_team : p.event_id??p.eventId??""}</small></td>
        <td style={{padding:"10px 7px"}}>{labels[p.market_key??""]??p.market_key??p.market??"–"}<small style={{display:"block",color:"#8fa198"}}>{p.outcome??"–"}</small></td>
        <td style={{padding:"10px 7px"}}>{fmt(p.line)}</td><td style={{padding:"10px 7px",fontWeight:800,color:"#83d5a0"}}>{fmt(p.price_decimal)}</td><td style={{padding:"10px 7px"}}>{p.bookmaker??"–"}</td><td style={{padding:"10px 7px",color:"#9eafa7"}}>{p.last_update?new Date(p.last_update).toLocaleTimeString("de-DE"):"–"}</td>
       </tr>)}</tbody>
      </table>
     </div><p style={{color:"#9eafa7",fontSize:12}}>Zeige {Math.min(filtered.length,100)} von {filtered.length} passenden Zeilen. Noch keine Value-Bewertung: dafür werden die Quoten im nächsten Schritt mit unseren Modellwahrscheinlichkeiten verknüpft.</p>
    </>}
    <p style={{color:"#e6c98a",marginTop:14}}>{result.disclaimer}</p>
   </>}
  </div>}
 </section>;
}
