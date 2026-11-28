import { NextResponse } from "next/server";
import { getUpcomingGames, getPlayerSeasonStats, getGameForecasts } from "@/lib/nba/provider";
import type { PlayerProjection } from "@/lib/nba/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type OddsRow = {
  event_id?: string; player?: string; team?: string; market_key?: string; market?: string;
  bookmaker?: string; bookmaker_title?: string; line?: number; over_price?: number; under_price?: number;
  age_seconds?: number; period?: string; home_team?: string; away_team?: string;
};

const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const mean = (xs: number[]) => xs.reduce((a,b)=>a+b,0)/xs.length;
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m=mean(xs); return Math.sqrt(xs.reduce((s,x)=>s+(x-m)**2,0)/(xs.length-1));
};
function cdf(z: number) {
  const sign=z<0?-1:1; z=Math.abs(z);
  const t=1/(1+0.2316419*z);
  const d=0.3989423*Math.exp(-z*z/2);
  const p=1-d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));
  return sign===1?p:1-p;
}
function decimalOdds(value: unknown): number | null {
  const n=Number(value); if (!Number.isFinite(n) || n===0) return null;
  return n>0 ? 1+n/100 : 1+100/Math.abs(n);
}
function flatten(value: any): OddsRow[] {
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (!value || typeof value!=="object") return [];
  if (value.player || value.market_key) {
    if (Array.isArray(value.books)) return value.books.map((b:any)=>({...value,...b,bookmaker:b.bookmaker??b.key??b.title??value.bookmaker,bookmaker_title:b.bookmaker_title??b.title??value.bookmaker_title}));
    return [value as OddsRow];
  }
  for (const k of ["data","results","rows","props","items"]) if (value[k]!==undefined) return flatten(value[k]);
  return [];
}
function probability(projection: PlayerProjection, line: number, side: "OVER"|"UNDER") {
  const values=projection.recentGames.slice(0,15).map(g=>g.points).filter(Number.isFinite);
  if (values.length<8) return null;
  const season=projection.seasonAverage;
  const recent=values.slice(0,10);
  const recentMean=mean(recent);
  const mu=0.4*season+0.6*recentMean;
  const sigma=Math.max(2.8,sd(values));
  const z=(line+(side==="OVER"?0.5:-0.5)-mu)/sigma;
  const p=side==="OVER"?1-cdf(z):cdf(z);
  return Math.round(p*1000)/10;
}
export async function GET() {
  try {
    const key=process.env.PARLAY_API_KEY;
    if (!key) return NextResponse.json({error:"PARLAY_API_KEY fehlt."},{status:503});
    const scheduled=(await getUpcomingGames()).filter(game=>game.status==="scheduled");
    // Nur den nächsten anstehenden NBA-Spieltag laden, nicht die komplette 7-Tage-Vorschau.
    const nextDate=scheduled
      .map(game=>game.date ? new Date(game.date).toISOString().slice(0,10) : "")
      .filter(Boolean)
      .sort()[0];
    const games=nextDate ? scheduled.filter(game=>game.date && new Date(game.date).toISOString().slice(0,10)===nextDate) : [];
    const players=await getPlayerSeasonStats(games);
    const forecasts=await getGameForecasts(games,players);
    // Erst die offizielle Buchmacher-Registry lesen: unbekannte Keys verursachen bei /props HTTP 400.
    const registryResponse=await fetch("https://parlay-api.com/v1/bookmakers",{headers:{Accept:"application/json"},cache:"no-store"});
    if (!registryResponse.ok) throw new Error("ParlayAPI-Buchmacherliste meldet HTTP "+registryResponse.status);
    const registry=await registryResponse.json();
    const registryRows=Array.isArray(registry)?registry:Array.isArray(registry?.data)?registry.data:[];
    const requestedBooks=["bet365","betano"];
    const supportedBooks=requestedBooks.filter(book=>registryRows.some((item:any)=>
      norm(item.key)===book && item.status==="active" && Array.isArray(item.endpoints) && item.endpoints.includes("props")
    ));
    if (!supportedBooks.length) throw new Error("ParlayAPI bietet aktuell weder bet365 noch betano für Spieler-Props an.");
    const propsUrl="https://parlay-api.com/v1/sports/basketball_nba/props?markets=player_points&bookmakers="+supportedBooks.join(",")+"&limit=10000&offset=0";
    const response=await fetch(propsUrl,{headers:{"X-API-Key":key,Accept:"application/json"},cache:"no-store"});
    if (!response.ok) {
      const errorBody=await response.text();
      throw new Error("ParlayAPI /props HTTP "+response.status+": "+errorBody.slice(0,500));
    }
    const payload=await response.json();
    const odds=flatten(payload);
    const projections=forecasts.flatMap(f=>f.playerProjections);
    const diagnostics={
      games:games.length,
      rosterPlayers:players.length,
      projections:projections.length,
      oddsRows:odds.length,
      pointsMarketRows:0,
      allowedBookRows:0,
      matchedPlayers:0,
      rowsWithSample:0,
      rowsWithPrice:0,
      rowsAtOrAboveThreshold:0,
      bookmakers:Array.from(new Set(odds.map(r=>r.bookmaker_title??r.bookmaker).filter(Boolean))),requestedBooks:supportedBooks
    };
    const picks:any[]=[];
    let bestCandidate:any=null;
    for (const row of odds) {
      const market=norm(row.market_key??row.market);
      if (!(market==="playerpoints"||market==="player_points"||market==="points") || !row.player || typeof row.line!=="number") continue;
      diagnostics.pointsMarketRows++;
      const book=norm(row.bookmaker_title??row.bookmaker);
      if (!(book==="bet365"||book==="b365"||book==="betano")) continue;
      diagnostics.allowedBookRows++;
      const player=projections.find(p=>norm(p.playerName)===norm(row.player));
      if (!player) continue;
      diagnostics.matchedPlayers++;
      if (player.recentGames.length<8 || player.injury?.status==="OUT" || player.injury?.status==="DOUBTFUL" || player.injury?.status==="QUESTIONABLE" || player.injury?.status==="GTD") continue;
      diagnostics.rowsWithSample++;
      const over=decimalOdds(row.over_price), under=decimalOdds(row.under_price);
      if (over || under) diagnostics.rowsWithPrice++;
      for (const side of ["OVER","UNDER"] as const) {
        const oddsValue=side==="OVER"?over:under;
        const chance=probability(player,row.line,side);
        if (chance===null || !oddsValue) continue;
        if (chance>=80) diagnostics.rowsAtOrAboveThreshold++;
        const candidate={id:[row.event_id,row.player,row.line,side,book].join("|"),player:player.playerName,team:player.teamAbbreviation,opponent:row.away_team&&row.home_team?row.away_team+" @ "+row.home_team:"NBA",line:row.line,side,probability:chance,projection:Math.round((.4*player.seasonAverage+.6*mean(player.recentGames.slice(0,10).map(g=>g.points)))*10)/10,odds:oddsValue,bookmaker:book==="b365"?"bet365":book, sample:player.recentGames.length,seasonAverage:player.seasonAverage,recentAverage:Math.round(mean(player.recentGames.slice(0,10).map(g=>g.points))*10)/10,minutes:player.expectedMinutes,period:row.period??"FULL",ageSeconds:row.age_seconds??null};
        if (!bestCandidate || candidate.probability>bestCandidate.probability) bestCandidate=candidate;
        if (chance<80) continue;
        picks.push(candidate);
      }
    }
    picks.sort((a,b)=>b.probability-a.probability);
    return NextResponse.json({generatedAt:new Date().toISOString(),threshold:80,picks,bestCandidate,diagnostics,rawOddsCount:odds.length,method:"Unabhängige Schätzung aus Saison-Punktewert, letzten 10 Spielen und Streuung der letzten 15 Spiele; Normalverteilungsmodell, nicht historisch kalibriert."},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    console.error("High-confidence picks failed:",error);
    return NextResponse.json({error:error instanceof Error?error.message:"Analyse fehlgeschlagen."},{status:502});
  }
}
