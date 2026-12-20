// Relais générique (ORIGINE = adresse cible), utilisé par redirection-numadapt-app/ pour relayer /api vers app-texteduc.numeduc.fr.
// L'API /api vérifie l'en-tête Origin : on le réécrit vers l'adresse cible.
export default {
  async fetch(request, env) {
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
