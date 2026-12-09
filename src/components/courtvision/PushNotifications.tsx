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
      setMessage("Benachrichtigungen sind auf diesem Gerät freigegeben.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Einrichtung fehlgeschlagen.");
    }
  }

  return (
    <section style={{ padding: "12px 14px", background: "linear-gradient(90deg, rgba(242,193,78,.12), rgba(242,193,78,.02))", border: "1px solid rgba(242,193,78,.45)", color: "#f3ece0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <svg width="30" height="30" viewBox="0 0 60 120" aria-hidden="true" style={{ flexShrink: 0 }}><path d="M34 0 L12 58 L30 58 L18 120 L50 46 L32 46 L44 0 Z" fill="#f2c14e" /></svg>
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong style={{ display: "block", fontSize: 18, letterSpacing: 1 }}>TIPPALARM</strong>
          <div style={{ fontSize: 12, color: "#bba98e", marginTop: 2 }}>Täglich gegen 18 Uhr die Top-Tipps aufs Handy</div>
        </div>
        <button type="button" onClick={enableNotifications} disabled={status === "loading" || status === "enabled"} style={{ border: 0, minHeight: 44, padding: "0 16px", flexShrink: 0, background: status === "enabled" ? "rgba(242,193,78,.18)" : "linear-gradient(180deg, #e23d3d, #8e1219)", color: status === "enabled" ? "#f2c14e" : "#fff2c2", fontWeight: 700, fontSize: 14, letterSpacing: 1.5, boxShadow: status === "enabled" ? "none" : "0 0 14px rgba(226,61,61,.5)", cursor: status === "enabled" ? "default" : "pointer" }}>
          {status === "loading" ? "BITTE WARTEN …" : status === "enabled" ? "✓ AKTIV" : "AKTIVIEREN"}
        </button>
      </div>
      {message && <p role="status" style={{ fontSize: 12, lineHeight: 1.5, color: status === "error" ? "#ff9b9b" : "#e7d9bd", margin: "10px 0 0" }}>{message}</p>}
    </section>
  );
}
