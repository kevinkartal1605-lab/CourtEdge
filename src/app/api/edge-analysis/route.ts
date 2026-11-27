import { NextResponse } from "next/server";
import { getUpcomingGames, getGameForecasts, getPlayerSeasonStats } from "@/lib/nba/provider";
import { buildEdgeAnalysis } from "@/lib/nba/edge-engine";
export const dynamic="force-dynamic";
export const revalidate=0;
export async function GET(){try{const games=await getUpcomingGames();const players=await getPlayerSeasonStats(games);const forecasts=await getGameForecasts(games,players);return NextResponse.json(buildEdgeAnalysis(games,forecasts),{headers:{"Cache-Control":"no-store"}});}catch(error){console.error("CourtEdge analysis failed:",error);return NextResponse.json({error:"Die Analyse konnte nicht geladen werden."},{status:503});}}
