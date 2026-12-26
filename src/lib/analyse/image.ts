/* ---------- Bild vorbereiten: verkleinern und lange Screenshots teilen ---------- */
export async function toChunks(file: File): Promise<string[]> {
  const url = URL.createObjectURL(file);
  try {
    // Erst als <img> laden, sonst über createImageBitmap (manche Android-WebViews)
    let img: HTMLImageElement | ImageBitmap;
    try {
      img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("Bildformat nicht lesbar")); i.src = url; });
    } catch (e) {
      if (typeof createImageBitmap !== "function") throw e;
      img = await createImageBitmap(file);
    }
    const nw = "naturalWidth" in img ? img.naturalWidth : img.width, nh = "naturalHeight" in img ? img.naturalHeight : img.height;
    if (!nw || !nh) throw new Error("Bild ist leer");
    const scale = Math.min(1, 720 / nw);
    const w = Math.round(nw * scale), h = Math.round(nh * scale);
    const MAX = 2400, OVERLAP = 140;
    const chunks: string[] = [];
    for (let y = 0; y < h; y += MAX - OVERLAP) {
      const ch = Math.min(MAX, h - y);
      const c = document.createElement("canvas");
      c.width = w; c.height = ch;
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("Zeichenfläche nicht verfügbar");
      ctx.drawImage(img, 0, y / scale, nw, ch / scale, 0, 0, w, ch);
      chunks.push(c.toDataURL("image/jpeg", 0.85));
      if (y + ch >= h) break;
    }
    return chunks;
  } finally { URL.revokeObjectURL(url); }
}

