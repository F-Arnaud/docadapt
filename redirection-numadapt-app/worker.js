// Ancienne adresse app-numadapt.numeduc.fr : l'appli s'appelle maintenant TextEduc (app-texteduc.numeduc.fr).
// Les pages renvoient vers la nouvelle adresse (301, même chemin). Les appels /api continuent d'être relayés,
// pour qu'une appli déjà ouverte ou installée sur l'ancienne adresse marche encore.
import relais from "../relais-app/worker.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return relais.fetch(request, env);
    return Response.redirect(new URL(url.pathname + url.search, env.NOUVELLE_ADRESSE).toString(), 301);
  }
};
