"use client";

import { pickTitle, sportName, sportPickText } from "../../lib/nba/picks";
import { useState } from "react";
import { Activity, CalendarDays, CircleDot, Layers3, Share2, Trophy, Undo2 } from "lucide-react";
import type { GameForecast } from "../../lib/nba/types";
import styles from "./CourtVisionDashboard.module.css";
import SlipEvaluation from "./SlipEvaluation";
import BilanzPanel from "./BilanzPanel";
import { EmptyState, getPlayerImage, getTeamLogo, resolveTeamAbbreviation } from "./shared";
import type { SavedSlip, useSavedSlips } from "./useSavedSlips";
import { shareSlipImage, shareSlipText } from "./shareSlip";

type Props = {
  savedSlips: SavedSlip[];
  setSavedSlips: (update: (current: SavedSlip[]) => SavedSlip[]) => void;
  sync: ReturnType<typeof useSavedSlips>["sync"];
  forecasts: GameForecast[];
  onRestore: (slip: SavedSlip) => void;
  /** Andere Sportarten: ohne Geräte-Sync (gibt es nur für NBA-Scheine) */
  hideSync?: boolean;
  /** Gemeinsame Scheine (Top-Tipps/Analyse): in den Bereich der Sportart kopieren.
   *  info = null heißt gemischter Schein; run liefert, wie viele geklappt haben. */
  copy?: { info: (id: string) => { area: string; done: boolean } | null; run: (ids: string[]) => number };
};

const copyButton = { minHeight: 44, padding: "8px 14px", borderRadius: 10, border: "1px solid rgba(226, 175, 54,.45)", background: "rgba(115, 43, 50,.18)", color: "#f1d89d", fontWeight: 800, fontSize: 13, cursor: "pointer" } as const;

export default function SlipsView({ savedSlips, setSavedSlips, sync, forecasts, onRestore, hideSync, copy }: Props) {
  const [copyMessage, setCopyMessage] = useState("");
  const copyable = copy ? savedSlips.filter((slip) => copy.info(slip.id)?.done === false).map((slip) => slip.id) : [];
  const mixedCount = copy ? savedSlips.filter((slip) => !copy.info(slip.id)).length : 0;
  function runCopy(ids: string[]) {
    const ok = copy?.run(ids) ?? 0;
    setCopyMessage(ok === ids.length ? `${ok} ${ok === 1 ? "Schein" : "Scheine"} kopiert.` : `${ok} von ${ids.length} kopiert – der Rest konnte nicht gespeichert werden.`);
  }
  const [evaluatingSlipId, setEvaluatingSlipId] = useState<string | null>(null);
  const evaluationSlip = savedSlips.find((slip) => slip.id === evaluatingSlipId) ?? null;
  const data = { forecasts };
  const syncToken = sync.token, setSyncToken = sync.setToken, cloudSyncEnabled = sync.enabled, syncStatus = sync.status, syncBusy = sync.busy, syncSlipsWithCloud = sync.run;
  const restoreSavedSlip = onRestore;
  const [shareOpenId, setShareOpenId] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<{ id: string; text: string } | null>(null);

  async function share(slip: SavedSlip, number: number, kind: "image" | "text") {
    try {
      const outcome = kind === "image" ? await shareSlipImage(slip, number) : await shareSlipText(slip, number);
      const text = outcome === "downloaded" ? "Bild gespeichert." : outcome === "copied" ? "Text kopiert – einfach einfügen." : outcome === "shared" ? "Geteilt." : "";
      setShareMessage(text ? { id: slip.id, text } : null);
      if (outcome !== "cancelled") setShareOpenId(null);
    } catch (error) {
      console.warn("Teilen fehlgeschlagen:", error);
      setShareMessage({ id: slip.id, text: "Teilen hat nicht geklappt." });
    }
  }

  return (
    <>
              {evaluationSlip ? (
                <SlipEvaluation
                  slip={evaluationSlip}
                  slipNumber={savedSlips.length - savedSlips.findIndex((item) => item.id === evaluationSlip.id)}
                  onBack={() => setEvaluatingSlipId(null)}
                  portraitFor={(pick) => {
                    if (pick.playerImage) return pick.playerImage;
                    const match = data.forecasts.flatMap((forecast) => forecast.playerProjections).find((player) => player.playerName.toLowerCase() === pick.name.toLowerCase());
                    return match ? getPlayerImage(String(match.id)) : undefined;
                  }}
                  logoFor={(pick) => {
                    if (pick.teamLogo) return pick.teamLogo;
                    if (pick.type !== "Team") return undefined;
                    const code = resolveTeamAbbreviation(pick.name, pick.teamAbbreviation);
                    return code ? getTeamLogo(code) : undefined;
                  }}
                />
              ) : (
              <>
              {savedSlips.length > 0 && (
                <div className={styles.slipSummaryGrid} style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 11 }}>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 3" }}><span className={styles.slipSummaryIcon}><Layers3 size={20} /></span><div><small>Gesamt Scheine</small><strong>{savedSlips.length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 3" }}><span className={`${styles.slipSummaryIcon} ${styles.slipSummaryStake}`}><Activity size={20} /></span><div><small>Gesamte Einsätze</small><strong>{savedSlips.reduce((sum, slip) => sum + slip.stake, 0).toLocaleString("de-DE", { style: "currency", currency: "EUR" })}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={styles.slipSummaryIcon} style={{ color: "#e6b84e", background: "rgba(180, 46, 59,.15)" }}><Trophy size={20} /></span><div><small>Gewonnen</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "gewonnen").length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={`${styles.slipSummaryIcon} ${styles.slipSummaryOpen}`}><CircleDot size={20} /></span><div><small>Offen</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "offen").length}</strong></div></div>
                  <div className={styles.slipSummaryCard} style={{ gridColumn: "span 2" }}><span className={styles.slipSummaryIcon} style={{ color: "#ff8585", background: "rgba(220,75,75,.15)" }}><Activity size={20} /></span><div><small>Verloren</small><strong>{savedSlips.filter((slip) => slip.status.toLowerCase() === "verloren").length}</strong></div></div>
                </div>
              )}
              {savedSlips.length > 0 && <div style={{ marginTop: 16 }}><BilanzPanel slips={savedSlips} /></div>}
              <div className={styles.slipsSectionHeading}>
                <div><h3>Gespeicherte Scheine</h3></div>
                <span className={styles.slipsCount}>{savedSlips.length} {savedSlips.length === 1 ? "Schein" : "Scheine"}</span>
              </div>
              {copy && savedSlips.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "0 0 14px" }}>
                  {copyable.length > 0 && <button type="button" onClick={() => runCopy(copyable)} style={copyButton}>Alle in ihre Bereiche kopieren ({copyable.length})</button>}
                  <span role="status" style={{ fontSize: 13, color: copyMessage ? "#75d99c" : "#a9a59f" }}>
                    {copyMessage || (copyable.length ? "Die Scheine bleiben auch hier." : mixedCount === savedSlips.length ? "" : "Alle Scheine einer Sportart liegen in ihrem Bereich.")}
                  </span>
                </div>
              )}
              {savedSlips.length === 0 ? <EmptyState title="Noch keine gespeicherten Scheine" description="Erstelle unter Kombis eine Auswahl und speichere sie als Schein." /> : (
                <div className={styles.slipsList}>
                  {savedSlips.map((slip, slipIndex) => {
                    const status = slip.status.toLowerCase();
                    const statusClass = status === "gewonnen" ? styles.slipStatusWon : status === "verloren" ? styles.slipStatusLost : styles.slipStatusOpen;
                    const activePicks = slip.picks.filter((pick) => pick.result !== "push" && pick.result !== "void");
                    const hasCompleteOdds = activePicks.length > 0 && activePicks.every((pick) => typeof pick.odds === "number" && Number.isFinite(pick.odds) && pick.odds >= 1);
                    const totalOdds = activePicks.length === 0 ? 1 : hasCompleteOdds ? activePicks.reduce((product, pick) => product * (pick.odds as number), 1) : undefined;
                    const allSettled = slip.picks.every((pick) => ["gewonnen", "verloren", "push", "void"].includes(pick.result ?? ""));
                    const totalPayout = slip.status === "verloren" ? 0 : allSettled && totalOdds !== undefined ? slip.stake * totalOdds : undefined;
                    const money = (value: number) => value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
                    const copyInfo = copy?.info(slip.id);
                    return <article key={slip.id} className={styles.slipCard}>
                      <div className={styles.slipCardHeader}>
                        <div className={styles.slipIdentity}><span className={styles.slipTicketIcon}><Layers3 size={22} /></span><div><strong>Schein #{String(savedSlips.length - slipIndex).padStart(4, "0")}</strong><small><CalendarDays size={13} /> {new Date(slip.createdAt).toLocaleString("de-DE")}</small></div></div>
                        <div className={styles.slipTotalOdds}><small>Gesamtquote</small><strong>{totalOdds === undefined ? "–" : totalOdds.toFixed(2)}</strong></div>
                        <span className={`${styles.slipStatus} ${statusClass}`}><i />{slip.status}</span>
                        <div className={styles.slipFinancials}>
                          <div className={styles.slipMoney}><small>Einsatz</small><strong>{money(slip.stake)}</strong></div>
                          <div className={styles.slipPayout}><span>{slip.status === "verloren" ? "Auszahlung" : "Auszahlung"}</span><strong>{totalPayout === undefined ? "–" : money(totalPayout)}</strong></div>
                        </div>
                        <button type="button" onClick={() => restoreSavedSlip(slip)} aria-label="Schein in Kombi-Builder zurückholen" title="Schein bearbeiten" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, border: "1px solid rgba(226, 175, 54,.35)", borderRadius: 9, color: "#e7bd5a", background: "rgba(115, 43, 50,.14)", cursor: "pointer" }}><Undo2 size={17} /></button>
                        <button type="button" onClick={() => { setShareOpenId((current) => current === slip.id ? null : slip.id); setShareMessage(null); }} aria-expanded={shareOpenId === slip.id} aria-label="Schein teilen" title="Schein teilen" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 34, height: 34, border: "1px solid rgba(226, 175, 54,.35)", borderRadius: 9, color: "#e7bd5a", background: shareOpenId === slip.id ? "rgba(232, 179, 57,.18)" : "rgba(115, 43, 50,.14)", cursor: "pointer" }}><Share2 size={16} /></button>
                        <button type="button" onClick={() => setEvaluatingSlipId(slip.id)} style={{ padding: "8px 11px", border: "1px solid rgba(226, 175, 54,.4)", borderRadius: 9, color: "#efd18c", background: "rgba(115, 43, 50,.14)", fontWeight: 800, cursor: "pointer" }}>Auswerten</button>
                        <button type="button" className={styles.slipDelete} onClick={() => setSavedSlips((items) => items.filter((item) => item.id !== slip.id))}>Löschen</button>
                      </div>
                      {(shareOpenId === slip.id || shareMessage?.id === slip.id) && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 14px", borderTop: "1px solid rgba(226, 175, 54,.18)" }}>
                          {shareOpenId === slip.id && (
                            <>
                              <span style={{ fontSize: 12, color: "#a9a59f", fontWeight: 700 }}>Teilen als</span>
                              <button type="button" onClick={() => share(slip, savedSlips.length - slipIndex, "image")} style={{ padding: "7px 12px", borderRadius: 99, border: "1px solid rgba(226, 175, 54,.45)", background: "rgba(115, 43, 50,.18)", color: "#f1d89d", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>🖼️ Bild</button>
                              <button type="button" onClick={() => share(slip, savedSlips.length - slipIndex, "text")} style={{ padding: "7px 12px", borderRadius: 99, border: "1px solid rgba(226, 175, 54,.45)", background: "rgba(115, 43, 50,.18)", color: "#f1d89d", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>📝 Text</button>
                            </>
                          )}
                          {shareMessage?.id === slip.id && <span role="status" style={{ fontSize: 12, color: "#75d99c", fontWeight: 700 }}>{shareMessage.text}</span>}
                        </div>
                      )}
                      {copy && (
                        <div style={{ padding: "10px 0", borderBottom: "1px solid rgba(231, 188, 89,.13)", fontSize: 13 }}>
                          {!copyInfo ? <span style={{ color: "#a9a59f" }}>Gemischter Schein – bleibt hier</span>
                            : copyInfo.done ? <span style={{ color: "#75d99c", fontWeight: 700 }}>✓ Liegt auch in {copyInfo.area}</span>
                            : <button type="button" onClick={() => runCopy([slip.id])} style={copyButton}>In {copyInfo.area} kopieren</button>}
                        </div>
                      )}
                      <div className={styles.slipLegs}>
                        {slip.picks.map((pick, index) => {
                          const isPlayerPick = pick.type === "Spieler";
                          const matchingPlayer = isPlayerPick
                            ? data.forecasts.flatMap((forecast) => forecast.playerProjections).find((player) => player.playerName.toLowerCase() === pick.name.toLowerCase())
                            : undefined;
                          const portrait = pick.playerImage || (matchingPlayer ? getPlayerImage(String(matchingPlayer.id)) : undefined);
                          const [awayCode, homeCode] = pick.gameLabel.split(/\s+vs\.?\s+/i).map((value) => value.trim().toUpperCase());
                          const teamCode = pick.type === "Team" ? resolveTeamAbbreviation(pick.name) : "";
                          return <div key={`${slip.id}-${index}`} className={styles.slipLeg}>
                            <span className={styles.slipLegNumber}>{index + 1}</span>
                            {isPlayerPick ? <div className={styles.slipPlayerPortrait}>
                              {portrait ? <img src={portrait} alt={pick.name} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <span>{pick.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}
                            </div> : <div className={styles.slipPlayerPortrait}>
                              {pick.teamLogo ? <img src={pick.teamLogo} alt={pick.name} loading="lazy" /> : teamCode && !pick.sport ? <img src={getTeamLogo(teamCode)} alt={pick.name} loading="lazy" /> : <Layers3 size={25} />}
                            </div>}
                            <div className={styles.slipLegMain}>
                              <strong>{pickTitle(pick).name}</strong>
                              <div className={styles.slipLegMeta}><span>{pick.sport ? sportName(pick.sport) : pick.type}{pick.sport ? (pickTitle(pick).stat ? ` · ${pickTitle(pick).stat}` : "") : pick.market ? ` · ${pick.market}` : ""}</span>
                                {awayCode && homeCode && <span className={styles.slipMatchupLogos}><img src={getTeamLogo(awayCode)} alt={awayCode} loading="lazy" /><small>vs.</small><img src={getTeamLogo(homeCode)} alt={homeCode} loading="lazy" /></span>}
                              </div>
                              <span className={`${styles.slipDirectionText} ${pick.direction === "UNDER" ? styles.slipUnderText : styles.slipOverText}`}>{pick.period ? `${({ q1: "1. Viertel", q2: "2. Viertel", q3: "3. Viertel", q4: "4. Viertel", h1: "1. Halbzeit", h2: "2. Halbzeit" } as Record<string, string>)[pick.period]} · ` : ""}{pick.sport ? `${sportPickText(pick)} · ${pick.gameLabel}` : pick.draw ? "Unentschieden" : pick.market === "WINNER" ? "Sieger" : pick.market?.startsWith("MOST_") ? `Meiste ${pick.market === "MOST_PTS" ? "Punkte" : pick.market === "MOST_REB" ? "Rebounds" : "Assists"} im Spiel` : pick.market === "HANDICAP" ? `Handicap ${pick.line > 0 ? "+" : ""}${pick.line}` : `${pick.market === "PTS" ? "Punkte" : pick.market === "REB" ? "Rebounds" : pick.market === "AST" ? "Assists" : pick.market ?? pick.type} · ${pick.direction} ${pick.line}`}</span>
                            </div>
                            <div style={{ display: "grid", justifyItems: "end", gap: 4 }}>
                              {typeof pick.odds === "number" && Number.isFinite(pick.odds) && <span className={styles.slipLegOdds}>Quote {pick.odds.toFixed(2)}</span>}
                              {pick.result && pick.result !== "offen" && <small style={{ color: pick.result === "gewonnen" ? "#75d99c" : pick.result === "verloren" ? "#ff8585" : "#e23c3c", fontWeight: 800 }}>{pick.result === "gewonnen" ? "Gewonnen" : pick.result === "verloren" ? "Verloren" : pick.result === "push" ? "Push" : "Nicht gespielt"}{typeof pick.actualValue === "number" ? ` · Ist ${pick.actualValue}` : ""}</small>}
                              {pick.resultReason && <small style={{ color: "#bab5af" }}>{pick.resultReason}</small>}
                            </div>
                          </div>;
                        })}
                      </div>
                      <div className={styles.slipCardFooter}><span><CircleDot size={14} /> {slip.picks.length} {slip.picks.length === 1 ? "Tipp" : "Tipps"}</span><span>{slip.checkedAt ? `Zuletzt geprüft: ${new Date(slip.checkedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : "Automatische Auswertung aktiv · Prüfung alle 60 Sekunden"}</span></div>
                    </article>;
                  })}
                </div>
              )}
              {/* Geräte-Synchronisierung: braucht man nur einmal, daher eingeklappt am Ende */}
              {!hideSync && <details style={{ margin: "22px 0 0", padding: 16, border: "1px solid rgba(226, 175, 54,.25)", borderRadius: 14, background: "rgba(75, 25, 30,.12)" }}>
                <summary style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, cursor: "pointer", listStyle: "none" }}>
                  <strong style={{ color: "#ecca7a" }}>Geräte-Sync ▾</strong>
                  <span style={{ color: cloudSyncEnabled ? "#75d99c" : "#a39c92", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>{cloudSyncEnabled ? "CLOUD AKTIV" : "NICHT VERBUNDEN"}</span>
                </summary>
                <p style={{ margin: "8px 0 0", color: "#bab5af", fontSize: 13 }}>{syncStatus}</p>
                <div style={{ display: "flex", gap: 9, marginTop: 12, flexWrap: "wrap" }}>
                  <input aria-label="CourtVision Synchronisierungscode" type="password" value={syncToken} onChange={(event) => setSyncToken(event.target.value)} placeholder="Synchronisierungscode eingeben" autoComplete="off" style={{ flex: "1 1 220px", minWidth: 0, padding: "11px 12px", borderRadius: 9, border: "1px solid rgba(178, 167, 152,.3)", background: "rgba(0,0,0,.2)", color: "inherit", font: "inherit", fontSize: 15 }} />
                  <button type="button" onClick={syncSlipsWithCloud} disabled={syncBusy || !syncToken.trim()} style={{ padding: "10px 16px", borderRadius: 9, border: 0, background: "#83232d", color: "white", fontWeight: 700, cursor: syncBusy ? "wait" : "pointer", opacity: syncBusy ? .7 : 1 }}>{syncBusy ? "Synchronisiere …" : "Jetzt synchronisieren"}</button>
                </div>
                <small style={{ display: "block", marginTop: 9, color: "#a9a59f", lineHeight: 1.45 }}>Nutze auf Handy und Tablet denselben Code. Er wird nur lokal auf diesem Gerät gespeichert. Deine bisherigen Scheine werden beim ersten Abgleich mit den Cloud-Daten zusammengeführt.</small>
              </details>}
              </>
              )}
    </>
  );
}
