import { verifierAcces } from "./acces-testeurs.js";

// Relais Cloudflare de TextEduc (hébergée sur Vercel) : sert l'appli sous une adresse numeduc.fr.
// Utilisé par relais-app/ (app-texteduc.numeduc.fr) et relais-web/ (texteduc.numeduc.fr), avec ORIGINE différente.
// L'API /api vérifie l'en-tête Origin : on le réécrit vers l'adresse Vercel, comme le relais web.
export default {
  async fetch(request, env) {
    // Accès réservé aux testeurs NumEduc si l'interrupteur de numeduc.fr/testeur-admin est sur « testeurs ».
    // Seul relais-web/ (texteduc.numeduc.fr) a l'espace TESTEURS : sans lui, l'accès reste ouvert.
    const refus = await verifierAcces(request, env);
    if (refus) return refus;
    const origine = env.ORIGINE;
    const origineHote = new URL(origine).host;
    const url = new URL(request.url);
    const cible = new URL(url.pathname + url.search, origine);
    const headers = new Headers(request.headers);
    headers.delete("host");
    if (headers.has("origin")) headers.set("origin", origine);
    if (headers.has("referer")) headers.set("referer", origine + "/");
    const init = { method: request.method, headers, redirect: "manual" };
    if (!["GET", "HEAD"].includes(request.method)) init.body = request.body;
    const res = await fetch(cible, init);
    const out = new Response(res.body, res);
    const loc = out.headers.get("location");
    if (loc) {
      try {
        const l = new URL(loc, origine);
        if (l.host === origineHote) { l.protocol = url.protocol; l.host = url.host; out.headers.set("location", l.toString()); }
      } catch (e) { /* on garde l'en-tête tel quel */ }
    }
    return out;
  }
};
