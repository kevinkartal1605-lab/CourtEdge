import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";

// Benachrichtigungen auch zeigen, wenn die App offen ist
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Erlaubnis holen und den Push-Schlüssel dieses Handys besorgen */
async function registerForPush(): Promise<string | null> {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "CourtEdge", importance: Notifications.AndroidImportance.HIGH, lightColor: "#e8b339", vibrationPattern: [0, 200, 120, 200] });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return null;
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
    return (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
  } catch {
    return null;
  }
}

/** CourtEdge als App: zeigt die Cloudflare-Seite im Vollbild. */
const SITE = "https://courtedge.kevinkartal1605.workers.dev";
const HOST = new URL(SITE).host;

export default function App() {
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [uri, setUri] = useState(SITE);

  useEffect(() => { registerForPush().then(setToken); }, []);

  // Tippen auf eine Benachrichtigung → passende Seite öffnen
  useEffect(() => {
    const open = (url?: unknown) => { if (typeof url === "string" && url.startsWith("/")) setUri(`${SITE}${url}?t=${Date.now()}`); };
    Notifications.getLastNotificationResponseAsync().then((r) => open(r?.notification.request.content.data?.url));
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data?.url));
    return () => sub.remove();
  }, []);

  // Push-Schlüssel an die Seite geben – die meldet ihn zusammen mit den Favoriten beim Server an
  const giveToken = useCallback(() => {
    if (!token) return;
    web.current?.injectJavaScript(`try{localStorage.setItem("courtedge-push-token",${JSON.stringify(token)});window.dispatchEvent(new Event("courtedge-push-token"));}catch(e){}true;`);
  }, [token]);
  useEffect(() => { giveToken(); }, [giveToken]);

  // Zurück-Taste: erst in der Seite zurück, erst ganz am Anfang die App schließen
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack.current) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  const onNav = useCallback((nav: WebViewNavigation) => { canGoBack.current = nav.canGoBack; }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar style="light" backgroundColor="#0b0405" />
        {offline ? (
          <View style={styles.center}>
            <Text style={styles.title}>Keine Verbindung</Text>
            <Text style={styles.text}>CourtEdge braucht Internet für die aktuellen Daten.</Text>
            <TouchableOpacity style={styles.button} onPress={() => { setOffline(false); setLoading(true); web.current?.reload(); }}>
              <Text style={styles.buttonText}>Nochmal versuchen</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <WebView
          ref={web}
          source={{ uri }}
          style={[styles.web, offline && { display: "none" }]}
          onNavigationStateChange={onNav}
          onLoadEnd={() => { setLoading(false); giveToken(); }}
          onError={() => setOffline(true)}
          pullToRefreshEnabled
          domStorageEnabled
          javaScriptEnabled
          allowsBackForwardNavigationGestures
          setSupportMultipleWindows={false}
          overScrollMode="never"
          applicationNameForUserAgent="CourtEdgeApp/1.0"
          // Fremde Links (z. B. Buchmacher) im normalen Browser öffnen
          onShouldStartLoadWithRequest={(req) => {
            try {
              const host = new URL(req.url).host;
              if (host && host !== HOST && req.url.startsWith("http")) { Linking.openURL(req.url); return false; }
            } catch { /* weiter */ }
            return true;
          }}
        />
        {loading && !offline ? (
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
            <Text style={styles.logo}>COURTEDGE</Text>
            <ActivityIndicator color="#e8b339" size="large" />
          </View>
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b0405" },
  web: { flex: 1, backgroundColor: "#0b0405" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0b0405", padding: 24, gap: 16 },
  logo: { color: "#e8b339", fontSize: 34, fontWeight: "900", letterSpacing: 4 },
  title: { color: "#f5f2ee", fontSize: 24, fontWeight: "800" },
  text: { color: "#a59c90", fontSize: 16, textAlign: "center" },
  button: { backgroundColor: "#e8b339", borderRadius: 999, paddingHorizontal: 24, paddingVertical: 12 },
  buttonText: { color: "#1a0507", fontWeight: "800", fontSize: 16 },
});
