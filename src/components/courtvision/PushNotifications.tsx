"use client";

import { useState } from "react";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: any) => void>;
  }
}

const APP_ID = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;

export default function PushNotifications() {
  const [status, setStatus] = useState<"idle" | "loading" | "enabled" | "error">("idle");
  const [message, setMessage] = useState("");

  async function enableNotifications() {
    if (!APP_ID) {
      setStatus("error");
      setMessage("Push-Dienst ist noch nicht verbunden. Die OneSignal-App-ID fehlt.");
      return;
    }
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setStatus("error");
      setMessage("Dieser Browser unterstützt keine Web-Push-Nachrichten.");
      return;
    }
    setStatus("loading");
    setMessage("Benachrichtigungen werden eingerichtet …");
    try {
      const existing = document.querySelector<HTMLScriptElement>('script[data-onesignal="true"]');
      if (!existing) {
        const script = document.createElement("script");
        script.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
        script.async = true;
        script.dataset.onesignal = "true";
        document.head.appendChild(script);
        await new Promise<void>((resolve, reject) => {
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("OneSignal konnte nicht geladen werden."));
        });
      }
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      await new Promise<void>((resolve, reject) => {
        window.OneSignalDeferred!.push(async (OneSignal: any) => {
          try {
            await OneSignal.init({ appId: APP_ID, serviceWorkerPath: "/OneSignalSDKWorker.js", serviceWorkerParam: { scope: "/" } });
            await OneSignal.Notifications.requestPermission();
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
      if (Notification.permission !== "granted") {
        throw new Error("Die Benachrichtigungsfreigabe wurde nicht erteilt.");
      }
      setStatus("enabled");
      setMessage("Benachrichtigungen sind auf diesem Gerät freigegeben. Der automatische Tipp-Alarm wird nach Verbindung des Versanddienstes aktiviert.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Einrichtung fehlgeschlagen.");
    }
  }

  return (
    <section style={{ margin: "12px 0", padding: 12, border: "1px solid #315443", borderRadius: 10, background: "#101a1e", color: "#eef4f1" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 180, flex: 1 }}>
          <strong style={{ fontSize: 13 }}>🔔 CourtEdge-Tippalarm</strong>
          <div style={{ fontSize: 11, color: "#9eafa7", marginTop: 4 }}>Push-Nachricht bei neuen Tipps ab 80 % Trefferwahrscheinlichkeit</div>
        </div>
        <button onClick={enableNotifications} disabled={status === "loading" || status === "enabled"} style={{ border: 0, borderRadius: 8, padding: "9px 12px", background: status === "enabled" ? "#315b43" : "#83d5a0", color: status === "enabled" ? "#eaffef" : "#07110c", fontWeight: 800, fontSize: 11 }}>
          {status === "loading" ? "Bitte warten …" : status === "enabled" ? "Freigegeben" : "Push aktivieren"}
        </button>
      </div>
      {message && <p role="status" style={{ fontSize: 11, lineHeight: 1.5, color: status === "error" ? "#e5a1a1" : "#a9cbb5", margin: "9px 0 0" }}>{message}</p>}
    </section>
  );
}
