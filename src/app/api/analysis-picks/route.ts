import { NextResponse } from "next/server";
// Ergebnisse (Analyse, Quoten) liefert das Vercel-CDN 10 Minuten aus, ohne die Funktion neu zu starten.
import { parlayCacheMinutes, parlayGet } from "@/lib/parlay-client";
import { getUpcomingGames, getPlayerSeasonStats, getGameForecasts } from "@/lib/nba/provider";
import type { PlayerProjection } from "@/lib/nba/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type OddsRow = {
  event_id?: string; player?: string; team?: string; market_key?: string; market?: string;
  bookmaker?: string; bookmaker_title?: string; line?: number; over_price?: number; under_price?: number;
  age_seconds?: number; period?: string; home_team?: string; away_team?: string;
};
type GameOddsEvent = {
  id?: string; home_team?: string; away_team?: string;
  bookmakers?: Array<{key?:string;title?:string;markets?:Array<{key?:string;outcomes?:Array<{name?:string;price?:number;point?:number}>}>}>;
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
function flattenGameOdds(value:any): GameOddsEvent[] {
  if (Array.isArray(value)) {
    return value.flatMap(item => {
      if (item && typeof item==="object" && (item.home_team || item.homeTeam) && Array.isArray(item.bookmakers)) return [item as GameOddsEvent];
      return flattenGameOdds(item);
    });
  }
  if (!value || typeof value!=="object") return [];
  for (const key of ["data","events","results","odds","items"]) {
    if (value[key]!==undefined) {
      const found=flattenGameOdds(value[key]);
      if (found.length) return found;
    }
  }
  if ((value.home_team || value.homeTeam) && Array.isArray(value.bookmakers)) return [value as GameOddsEvent];
  return [];
}
function probabilityFromMean(mu:number,line:number,side:"OVER"|"UNDER",sigma:number) {
  const z=(line+(side==="OVER"?0.5:-0.5)-mu)/Math.max(1,sigma);
  const p=side==="OVER"?1-cdf(z):cdf(z);
  return Math.round(p*1000)/10;
}
function probabilityCover(expectedMargin:number,spread:number,sigma=13.5) {
  const z=(expectedMargin+spread)/sigma;
  return Math.round((1-cdf(-z))*1000)/10;
}
function teamNameMatches(a:string,b:string) {
  return norm(a)===norm(b) || norm(a).includes(norm(b)) || norm(b).includes(norm(a));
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
/* ANALYSE OHNE QUOTEN-ABO
 * Wenn ParlayAPI nicht verfügbar ist (keine Credits / kein Key), rechnet das Lab
 * mit den kostenlosen ESPN-Daten eigene, setzbare Linien:
 * Spieler-Punktemarken (10+, 15+, …), Double-Double, Team-Punkte, Gesamtpunkte, Sieger.
 */
const MODEL_MIN=75;
function halfLine(x:number){return Math.floor(x)+0.5;}
function buildModelOnlyPicks(games:any[],forecasts:any[]){
  const picks:any[]=[];
  for (const forecast of forecasts) {
    const game=games.find((g:any)=>g.id===forecast.gameId);
    if (!game) continue;
    const homeTeam=game.homeTeam.name, awayTeam=game.awayTeam.name;
    const teamPoints=forecast.teamPointsProjections??[];
    const home=teamPoints.find((t:any)=>norm(t.teamAbbreviation)===norm(game.homeTeam.abbreviation));
    const away=teamPoints.find((t:any)=>norm(t.teamAbbreviation)===norm(game.awayTeam.abbreviation));
    const base={homeTeam,awayTeam,odds:0,bookmaker:"Eigene Linie",period:"FULL"};

    if (home && away) {
      const margin=home.projectedPoints-away.projectedPoints;
      const totalMean=home.projectedPoints+away.projectedPoints;
      // Sieger
      const homeChance=Math.round((1-cdf(-margin/13.5))*1000)/10;
      const fav=homeChance>=50?{name:homeTeam,chance:homeChance}:{name:awayTeam,chance:Math.round((100-homeChance)*10)/10};
      picks.push({...base,id:[game.id,"model","h2h",fav.name].join("|"),kind:"game",marketLabel:"Sieger",selection:fav.name,line:null,probability:fav.chance,projection:Math.round(Math.abs(margin)*10)/10});
      // Gesamtpunkte: sichere Über-Linie (Alternative Gesamtpunkte)
      let totalLine=halfLine(totalMean-0.85*17.5);
      picks.push({...base,id:[game.id,"model","total",totalLine].join("|"),kind:"game",marketLabel:"Alternative Gesamtpunkte",selection:"Over",side:"OVER",line:totalLine,probability:probabilityFromMean(totalMean,totalLine,"OVER",17.5),projection:Math.round(totalMean*10)/10});
      // Team-Punkte: sichere Über-Linie je Team
      for (const [team,proj,opp] of [[game.homeTeam,home,awayTeam],[game.awayTeam,away,homeTeam]] as const) {
        const line=halfLine(proj.projectedPoints-0.85*12.5);
        picks.push({...base,id:[game.id,"model","team",team.abbreviation,line].join("|"),kind:"team",marketLabel:"Team-Punkte",selection:"OVER",side:"OVER",line,team:team.name,opponent:opp,probability:probabilityFromMean(proj.projectedPoints,line,"OVER",12.5),projection:proj.projectedPoints});
      }
    }

    for (const player of forecast.playerProjections??[]) {
      const status=player.injury?.status;
      if (status==="OUT"||status==="DOUBTFUL"||status==="QUESTIONABLE"||status==="GTD") continue;
      const recent=(player.recentGames??[]).slice(0,15);
      if (recent.length<8 || (player.expectedMinutes??0)<22) continue;
      const recent10=recent.slice(0,10).map((g:any)=>g.points);
      const mu=.4*player.seasonAverage+.6*mean(recent10);
      if (!Number.isFinite(mu) || mu<10) continue;
      const playerBase={...base,kind:"player",player:player.playerName,team:player.teamAbbreviation,opponent:awayTeam+" @ "+homeTeam,sample:recent.length,seasonAverage:player.seasonAverage,recentAverage:Math.round(mean(recent10)*10)/10,minutes:player.expectedMinutes};
      // Höchste Punktemarke (10+, 15+, 20+ …) mit genug Wahrscheinlichkeit – gibt's bei Betano als Spieler-Punkte.
      let best:any=null;
      for (const mark of [10,15,20,25,30,35,40]) {
        const line=mark-0.5;
        const chance=probability(player,line,"OVER");
        if (chance!==null && chance>=MODEL_MIN) best={mark,line,chance};
      }
      if (best) picks.push({...playerBase,id:[game.id,"model","pts",player.id,best.line].join("|"),marketLabel:"Spieler-Punkte",selection:"OVER",side:"OVER",line:best.line,probability:best.chance,projection:Math.round(mu*10)/10});
      // Double-Double aus den letzten Spielen
      const dd=recent.filter((g:any)=>[g.points,g.rebounds,g.assists].filter((v:number)=>v>=10).length>=2).length/recent.length;
      if (dd>=0.6) picks.push({...playerBase,id:[game.id,"model","dd",player.id].join("|"),marketLabel:"Double-Double",selection:"JA",line:null,probability:Math.round(dd*1000)/10,projection:Math.round(mu*10)/10});
    }
  }
  return picks.filter(p=>p.probability>=60).sort((a,b)=>b.probability-a.probability);
}

function modelOnlyResponse(games:any[],players:any[],forecasts:any[],reason:string){
  const picks=buildModelOnlyPicks(games,forecasts);
  return NextResponse.json({
    generatedAt:new Date().toISOString(),mode:"model",notice:reason,threshold:80,picks,bestCandidate:picks[0]??null,
    diagnostics:{games:games.length,rosterPlayers:players.length,projections:forecasts.reduce((n:number,f:any)=>n+f.playerProjections.length,0),oddsRows:0,gameOddsEvents:0,gameMarkets:0,teamTotalRows:0,pointsMarketRows:0,allowedBookRows:0,matchedPlayers:0,rowsWithSample:0,rowsWithPrice:0,rowsAtOrAboveThreshold:picks.filter(p=>p.probability>=80).length,bookmakers:[]},
    method:"Eigene Linien ohne Buchmacher-Quoten: Spieler-Punktemarken aus Saisonwert und letzten 10 Spielen (Normalverteilung, Streuung der letzten 15), Double-Double aus den letzten 15 Spielen, Team-/Gesamtpunkte und Sieger aus den Team-Punkteprognosen.",
  },{headers:{"Cache-Control":"public, s-maxage=600, stale-while-revalidate=1800"}});
}

export async function GET() {
  try {
    const key=process.env.PARLAY_API_KEY;
    const scheduled=(await getUpcomingGames()).filter(game=>game.status==="scheduled");
    // Nur den nächsten anstehenden NBA-Spieltag laden, nicht die komplette 7-Tage-Vorschau.
    const nextDate=scheduled
      .map(game=>game.date ? new Date(game.date).toISOString().slice(0,10) : "")
      .filter(Boolean)
      .sort()[0];
    const games=nextDate ? scheduled.filter(game=>game.date && new Date(game.date).toISOString().slice(0,10)===nextDate) : [];
    const players=await getPlayerSeasonStats(games);
    const forecasts=await getGameForecasts(games,players);
    if (!key) return modelOnlyResponse(games,players,forecasts,"Kein Quoten-Zugang eingerichtet – Analyse mit eigenen Linien.");
    let parlayData:{propsResult:any;gameOddsResult:any;supportedPropBooks:string[];supportedGameBooks:string[]};
    try {
    // Erst die offizielle Buchmacher-Registry lesen: unbekannte Keys verursachen bei /props HTTP 400.
    // Buchmacherliste ändert sich kaum: 6 Stunden zwischenspeichern
    const registry=(await parlayGet("https://parlay-api.com/v1/bookmakers",{withKey:false,ttlMs:6*60*60*1000})).data as any;
    const registryRows=Array.isArray(registry)?registry:Array.isArray(registry?.data)?registry.data:[];
    const requestedBooks=["bet365","betano"];
    const supportedPropBooks=requestedBooks.filter(book=>registryRows.some((item:any)=>
      norm(item.key)===book && item.status==="active" && Array.isArray(item.endpoints) && item.endpoints.includes("props")
    ));
    const supportedGameBooks=requestedBooks.filter(book=>registryRows.some((item:any)=>
      norm(item.key)===book && item.status==="active" && Array.isArray(item.endpoints) && item.endpoints.includes("game_lines")
    ));
    if (!supportedPropBooks.length && !supportedGameBooks.length) throw new Error("ParlayAPI bietet aktuell weder bet365 noch betano für NBA-Märkte an.");

    // Beide Abfragen laufen über den Zwischenspeicher: innerhalb des Zeitfensters keine neuen Credits
    const [propsResult,gameOddsResult]=await Promise.all([
      supportedPropBooks.length?parlayGet("https://parlay-api.com/v1/sports/basketball_nba/props?markets=player_points,team_totals&bookmakers="+supportedPropBooks.join(",")+"&limit=10000&offset=0"):Promise.resolve(null),
      supportedGameBooks.length?parlayGet("https://parlay-api.com/v1/sports/basketball_nba/odds?markets=h2h,spreads,totals,alternate_spreads,alternate_totals&bookmakers="+supportedGameBooks.join(",")+"&oddsFormat=american"):Promise.resolve(null),
    ]);
    parlayData={propsResult,gameOddsResult,supportedPropBooks,supportedGameBooks};
    } catch (parlayError) {
      console.error("ParlayAPI nicht verfügbar, Lab nutzt eigene Linien:",parlayError);
      const msg=String(parlayError instanceof Error?parlayError.message:parlayError);
      const reason=/credit|kontingent|403/i.test(msg)
        ?"ParlayAPI-Credits sind aufgebraucht – Analyse mit eigenen Linien. Quoten bitte bei Betano prüfen."
        :"Quoten gerade nicht abrufbar – Analyse mit eigenen Linien.";
      return modelOnlyResponse(games,players,forecasts,reason);
    }
    const {propsResult,gameOddsResult,supportedPropBooks,supportedGameBooks}=parlayData;
    const propsPayload:any=propsResult?.data??[];
    const gameOddsPayload:any=gameOddsResult?.data??[];
    const creditsRemaining=[propsResult?.remaining,gameOddsResult?.remaining].filter((x):x is string=>Boolean(x)).map(Number).filter(Number.isFinite);
    const odds=flatten(propsPayload);
    const gameOdds=flattenGameOdds(gameOddsPayload);
    const projections=forecasts.flatMap(f=>f.playerProjections);
    const diagnostics={
      games:games.length,
      rosterPlayers:players.length,
      projections:projections.length,
      oddsRows:odds.length,
      gameOddsEvents:gameOdds.length,
      gameMarkets:0,
      teamTotalRows:0,
      pointsMarketRows:0,
      allowedBookRows:0,
      matchedPlayers:0,
      rowsWithSample:0,
      rowsWithPrice:0,
      rowsAtOrAboveThreshold:0,
      bookmakers:Array.from(new Set([...odds.map(r=>r.bookmaker_title??r.bookmaker),...gameOdds.flatMap(e=>(e.bookmakers??[]).map(b=>b.title??b.key))].filter(Boolean))),
      requestedBooks:{props:supportedPropBooks,game:supportedGameBooks}
    };
    const picks:any[]=[];
    let bestCandidate:any=null;

    // Spielmärkte: Moneyline, Handicap und Gesamtpunkte.
    for (const event of gameOdds) {
      const forecast=forecasts.find(f=>{
        const game=games.find(g=>g.id===f.gameId);
        return game && teamNameMatches(event.home_team??"",game.homeTeam.name) && teamNameMatches(event.away_team??"",game.awayTeam.name);
      });
      const game=forecast?games.find(g=>g.id===forecast.gameId):undefined;
      const teamPoints=forecast?.teamPointsProjections??[];
      const homeProjection=teamPoints.find(t=>game && norm(t.teamAbbreviation)===norm(game.homeTeam.abbreviation));
      const awayProjection=teamPoints.find(t=>game && norm(t.teamAbbreviation)===norm(game.awayTeam.abbreviation));
      if (!forecast || !game || !homeProjection || !awayProjection) continue;
      const homeMean=homeProjection.projectedPoints;
      const awayMean=awayProjection.projectedPoints;
      const margin=homeMean-awayMean;
      const totalMean=homeMean+awayMean;
      for (const book of event.bookmakers??[]) {
        const bookKey=norm(book.key??book.title);
        if (!(bookKey==="bet365"||bookKey==="b365"||bookKey==="betano")) continue;
        for (const market of book.markets??[]) {
          const marketKey=norm(market.key);
          for (const outcome of market.outcomes??[]) {
            const price=decimalOdds(outcome.price);
            if (!price) continue;
            let chance:number|null=null;
            let marketLabel="";
            let selection=outcome.name??"";
            let line=typeof outcome.point==="number"?outcome.point:null;
            if (marketKey==="h2h") {
              marketLabel="Sieger";
              chance=teamNameMatches(selection,game.homeTeam.name)?Math.round((1-cdf(-margin/13.5))*1000)/10:teamNameMatches(selection,game.awayTeam.name)?Math.round(cdf(-margin/13.5)*1000)/10:null;
            } else if ((marketKey==="spreads"||marketKey==="alternatespreads") && line!==null) {
              marketLabel=marketKey==="alternatespreads"?"Alternatives Handicap":"Handicap";
              const expected=teamNameMatches(selection,game.homeTeam.name)?margin:teamNameMatches(selection,game.awayTeam.name)?-margin:NaN;
              if (Number.isFinite(expected)) chance=probabilityCover(expected,line);
            } else if ((marketKey==="totals"||marketKey==="alternatetotals") && line!==null) {
              marketLabel=marketKey==="alternatetotals"?"Alternative Gesamtpunkte":"Gesamtpunkte";
              chance=probabilityFromMean(totalMean,line,selection.toLowerCase()==="over"?"OVER":"UNDER",17.5);
            }
            if (chance===null) continue;
            diagnostics.gameMarkets++;
            const candidate={id:[event.id,bookKey,marketKey,selection,line??"na"].join("|"),kind:"game",marketLabel,selection,line,probability:chance,odds:price,bookmaker:bookKey==="b365"?"bet365":bookKey,homeTeam:game.homeTeam.name,awayTeam:game.awayTeam.name,projection:Math.round(totalMean*10)/10,period:"FULL"};
            if (!bestCandidate || candidate.probability>bestCandidate.probability) bestCandidate=candidate;
            picks.push(candidate);
          }
        }
      }
    }

    for (const row of odds) {
      const market=norm(row.market_key??row.market);
      const book=norm(row.bookmaker_title??row.bookmaker);
      if (!(book==="bet365"||book==="b365"||book==="betano")) continue;

      // Team totals kommen ebenfalls über /props.
      if ((market==="teamtotals"||market==="teamtotal") && typeof row.line==="number") {
        const game=games.find(g=>teamNameMatches(row.home_team??"",g.homeTeam.name)&&teamNameMatches(row.away_team??"",g.awayTeam.name));
        const forecast=game?forecasts.find(f=>f.gameId===game.id):undefined;
        const teamProjection=forecast?.teamPointsProjections?.find(t=>
          teamNameMatches(row.team??"",t.teamAbbreviation) || teamNameMatches(row.team??"",game?.homeTeam.name??"") && norm(t.teamAbbreviation)===norm(game?.homeTeam.abbreviation) || teamNameMatches(row.team??"",game?.awayTeam.name??"") && norm(t.teamAbbreviation)===norm(game?.awayTeam.abbreviation)
        );
        if (!teamProjection) continue;
        diagnostics.teamTotalRows++;
        const over=decimalOdds(row.over_price),under=decimalOdds(row.under_price);
        for (const side of ["OVER","UNDER"] as const) {
          const price=side==="OVER"?over:under;
          if (!price) continue;
          const chance=probabilityFromMean(teamProjection.projectedPoints,row.line,side,12.5);
          const candidate={id:[row.event_id,row.team,row.line,side,book].join("|"),kind:"team",marketLabel:"Team-Punkte",selection:side,line:row.line,probability:chance,odds:price,bookmaker:book==="b365"?"bet365":book,team:row.team,homeTeam:row.home_team,awayTeam:row.away_team,projection:teamProjection.projectedPoints,period:row.period??"FULL"};
          if (!bestCandidate || candidate.probability>bestCandidate.probability) bestCandidate=candidate;
          picks.push(candidate);
        }
        continue;
      }
      if (!(market==="playerpoints"||market==="player_points"||market==="points") || !row.player || typeof row.line!=="number") continue;
      diagnostics.pointsMarketRows++;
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
        const candidate={id:[row.event_id,row.player,row.line,side,book].join("|"),kind:"player",marketLabel:"Spieler-Punkte",player:player.playerName,team:player.teamAbbreviation,opponent:row.away_team&&row.home_team?row.away_team+" @ "+row.home_team:"NBA",line:row.line,side,selection:side,probability:chance,projection:Math.round((.4*player.seasonAverage+.6*mean(player.recentGames.slice(0,10).map(g=>g.points)))*10)/10,odds:oddsValue,bookmaker:book==="b365"?"bet365":book, sample:player.recentGames.length,seasonAverage:player.seasonAverage,recentAverage:Math.round(mean(player.recentGames.slice(0,10).map(g=>g.points))*10)/10,minutes:player.expectedMinutes,period:row.period??"FULL",ageSeconds:row.age_seconds??null};
        if (!bestCandidate || candidate.probability>bestCandidate.probability) bestCandidate=candidate;
        picks.push(candidate);
      }
    }
    picks.sort((a,b)=>b.probability-a.probability);
    return NextResponse.json({generatedAt:new Date().toISOString(),cacheMinutes:parlayCacheMinutes(),creditsRemaining:creditsRemaining.length?Math.min(...creditsRemaining):null,threshold:80,picks,bestCandidate,diagnostics,rawOddsCount:odds.length,method:"Unabhängige Schätzung: Sieger/Handicap/Gesamtpunkte aus Team-Punkteprognosen und Streuungsannahmen; Team-Punkte aus Teamform; Spieler-Punkte aus Saisonwert, letzten 10 Spielen und Streuung der letzten 15 Spiele. Normalverteilungsmodell, nicht historisch kalibriert."},{headers:{"Cache-Control":"public, s-maxage=600, stale-while-revalidate=1800"}});
  } catch(error) {
    console.error("High-confidence picks failed:",error);
    return NextResponse.json({error:error instanceof Error?error.message:"Analyse fehlgeschlagen."},{status:502});
  }
}
