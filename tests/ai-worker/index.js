// Nur zum Testen: liest ein Bild per Workers AI aus (wird danach wieder gelöscht)
export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response("POST mit {model, prompt, image}", { status: 400 });
    const { model, prompt, image } = await request.json();
    const t = Date.now();
    try {
      const out = await env.AI.run(model, {
        max_tokens: 3000, temperature: 0,
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image } }] }],
      });
      return Response.json({ ms: Date.now() - t, out });
    } catch (e) {
      return Response.json({ ms: Date.now() - t, error: String(e) }, { status: 500 });
    }
  },
};
