import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

/** CourtEdge als App: zeigt die Cloudflare-Seite im Vollbild. */
const SITE = "https://courtedge.kevinkartal1605.workers.dev";
const HOST = new URL(SITE).host;

export default function App() {
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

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
          source={{ uri: SITE }}
          style={[styles.web, offline && { display: "none" }]}
          onNavigationStateChange={onNav}
          onLoadEnd={() => setLoading(false)}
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
