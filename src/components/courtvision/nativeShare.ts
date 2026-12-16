/**
 * Teilen in der CourtEdge-App (Expo-WebView): Dort gibt es weder Teilen-Menü für Dateien
 * noch Downloads. Die Seite schickt die Bilder deshalb an die App, die sie teilt oder
 * in der Galerie speichert. Außerhalb der App: null (normaler Weg).
 */
type Bridge = { postMessage: (data: string) => void };
const bridge = (): Bridge | undefined =>
  typeof window !== "undefined" ? (window as unknown as { ReactNativeWebView?: Bridge }).ReactNativeWebView : undefined;

export const inNativeApp = () => !!bridge();

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Bilder an die App geben. true = übergeben. */
export async function nativeShareFiles(files: File[], text?: string): Promise<boolean> {
  const b = bridge();
  if (!b) return false;
  const id = `s${Date.now()}`;
  b.postMessage(JSON.stringify({ type: "share-begin", id, count: files.length, text }));
  for (const file of files) {
    b.postMessage(JSON.stringify({ type: "share-file", id, name: file.name, data: await toBase64(file) }));
  }
  b.postMessage(JSON.stringify({ type: "share-end", id }));
  return true;
}

/** Text über das Teilen-Menü der App */
export function nativeShareText(text: string): boolean {
  const b = bridge();
  if (!b) return false;
  b.postMessage(JSON.stringify({ type: "share-text", text }));
  return true;
}
