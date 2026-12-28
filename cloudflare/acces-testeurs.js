// Accès aux applications réservé aux testeurs NumEduc (fichier commun, recopié tel quel dans
// les Workers des applications : exoeduc, pictoeduc, texteduc).
//
// L'interrupteur est UNE valeur dans l'espace KV « numeduc-testeurs » (clé reglage:acces) :
//   "tous"      -> tout le monde entre (valeur par défaut, aussi si la clé manque) ;
//   "inscrits"  -> il faut un compte NumEduc (numeduc.fr/inscription) ; un testeur confirmé en a un d'office ;
//   "testeurs"  -> seuls les testeurs confirmés et les participants à une formation entrent.
// On la change depuis la page https://numeduc.fr/admin (code administrateur).
// Une application peut aussi être réservée à elle seule, quel que soit l'interrupteur : variable
// ACCES = "testeurs" dans son wrangler.jsonc (ExoEduc depuis le 22/12/2026).
//
// Comptes : fiche utilisateur:<email> (src/comptes.js du dépôt numeduc). Le cookie est le même pour un
// compte et pour un testeur : il ne prouve que l'adresse, c'est la fiche relue qui donne les droits.
//
// La personne est reconnue grâce au cookie « numeduc_testeur », posé sur numeduc.fr et tous ses
// sous-domaines quand elle clique sur le lien reçu par mail. Le cookie est signé avec la clé
// reglage:secret du même espace KV ; la fiche testeur est relue à chaque fois, donc supprimer
// une personne dans la page admin lui retire l'accès aussitôt (à une minute près).

export const COOKIE_TESTEUR = "numeduc_testeur";
const CACHE_S = 60; // les réglages lus dans KV sont gardés 60 s en mémoire par Cloudflare

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlTexte(texte) {
  return b64url(new TextEncoder().encode(texte));
}
function texteDepuisB64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function cleSignature(kv) {
  const secret = await kv.get("reglage:secret", { cacheTtl: CACHE_S });
  if (!secret) throw new Error("reglage:secret absent de l'espace KV numeduc-testeurs");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function signer(kv, donnees) {
  const cle = await cleSignature(kv);
  return b64url(await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(donnees)));
}

function egal(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function modeAcces(kv) {
  if (!kv) return "tous";
  const v = await kv.get("reglage:acces", { cacheTtl: CACHE_S });
  return v === "testeurs" || v === "inscrits" ? v : "tous";
}

// Valeur du cookie : v1.<email en base64url>.<expiration en secondes>.<signature>
export async function fabriquerCookie(kv, email, dureeJours = 365) {
  const exp = Math.floor(Date.now() / 1000) + dureeJours * 86400;
  const corps = "v1." + b64urlTexte(email) + "." + exp;
  const valeur = corps + "." + (await signer(kv, "testeur|" + corps));
  return `${COOKIE_TESTEUR}=${valeur}; Domain=numeduc.fr; Path=/; Max-Age=${dureeJours * 86400}; Secure; HttpOnly; SameSite=Lax`;
}

function lireCookie(request) {
  const brut = request.headers.get("Cookie") || "";
  for (const part of brut.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === COOKIE_TESTEUR) return part.slice(i + 1);
  }
  return "";
}

// Adresse prouvée par le cookie (signature et date valides), sinon "". Ne donne aucun droit à elle seule.
export async function emailDuCookie(request, kv) {
  if (!kv) return "";
  const m = /^(v1\.([A-Za-z0-9_-]+)\.(\d{9,12}))\.([A-Za-z0-9_-]{40,60})$/.exec(lireCookie(request));
  if (!m) return "";
  if (Number(m[3]) * 1000 < Date.now()) return "";
  if (!egal(await signer(kv, "testeur|" + m[1]), m[4])) return "";
  try { return texteDepuisB64url(m[2]); } catch { return ""; }
}

// Renvoie l'adresse du testeur reconnu (cookie valide + fiche confirmée), sinon "".
export async function testeurReconnu(request, kv) {
  const email = await emailDuCookie(request, kv);
  if (!email) return "";
  const fiche = await kv.get("testeur:" + email, { type: "json", cacheTtl: CACHE_S });
  return fiche && fiche.statut === "confirme" ? email : "";
}

// Renvoie l'adresse de la personne connectée : testeur confirmé ou compte NumEduc, sinon "".
export async function compteReconnu(request, kv) {
  const testeur = await testeurReconnu(request, kv);
  if (testeur) return testeur;
  const email = await emailDuCookie(request, kv);
  if (!email) return "";
  return (await kv.get("utilisateur:" + email, { type: "json", cacheTtl: CACHE_S })) ? email : "";
}

// Participant à une formation : fiche.formation = { depuis, jusqu } sur son compte, posée dans /admin/utilisateurs.
// Il ouvre toutes les applications web, FluxEduc compris, avec des crédits illimités (credits.js).
// jusqu : dernier jour inclus (AAAA-MM-JJ, heure de Paris), "" = sans date de fin.
export function formationEnCours(fiche) {
  const f = fiche && fiche.formation;
  return !!f && (!f.jusqu || f.jusqu >= new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date()));
}
export async function compteEnFormation(kv, email) {
  return !!email && formationEnCours(await kv.get("utilisateur:" + email, { type: "json", cacheTtl: CACHE_S }));
}
export async function participantReconnu(request, kv) {
  return !!kv && compteEnFormation(kv, await emailDuCookie(request, kv));
}

// ---------------------------------------------------------------- Postes d'un compte établissement
// Une école, une institution ou une entreprise a UN compte ; chaque enseignant y relie ses ordinateurs avec son code
// (src/postes.js du dépôt numeduc). Le poste dépense les crédits du compte, et rien d'autre : compteReconnu l'ignore, donc tout ce qui gère
// le compte (suppression, achats, codes, liaison d'une application) lui est fermé sans qu'il faille y penser.
//   utilisateur:<email>.etablissement   { depuis, jusqu, personnes, nom, adresses }, posé dans /admin/utilisateurs ; retiré, tous les postes
//                                       s'arrêtent. jusqu : dernier jour payé de l'abonnement (AAAA-MM-JJ), "" = sans fin
//   poste:<email>:<id>                  { id, nom… } : une personne ; effacé, ses ordinateurs s'arrêtent (à une minute près)
// Cookie : même nom que celui d'un compte, valeur p1.<email en base64url>.<id>.<expiration>.<signature>
export const clePoste = (email, id) => `poste:${email}:${id}`;

export async function fabriquerCookiePoste(kv, email, id, dureeJours = 365) {
  const exp = Math.floor(Date.now() / 1000) + dureeJours * 86400;
  const corps = "p1." + b64urlTexte(email) + "." + id + "." + exp;
  const valeur = corps + "." + (await signer(kv, "poste|" + corps));
  return `${COOKIE_TESTEUR}=${valeur}; Domain=numeduc.fr; Path=/; Max-Age=${dureeJours * 86400}; Secure; HttpOnly; SameSite=Lax`;
}

// Abonnement d'un an au logiciel PC : après le dernier jour payé, l'établissement a encore 15 jours pour le renouveler. Ensuite ses postes
// ne créent plus rien ; ses crédits et ses codes sont gardés, et tout repart dès que la date est repoussée.
export const DELAI_ABONNEMENT_JOURS = 15;
const jourDeParis = (ms) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(ms));
/** "" (à jour ou sans fin), "retard" (dans les 15 jours) ou "arret". */
export function etatAbonnement(etablissement) {
  const jusqu = etablissement && etablissement.jusqu;
  if (!jusqu || jusqu >= jourDeParis(Date.now())) return "";
  return jusqu >= jourDeParis(Date.now() - DELAI_ABONNEMENT_JOURS * 86400000) ? "retard" : "arret";
}

/** { compte, id, nom, testeur, etablissement, arret } si la requête vient d'un poste toujours relié à un compte établissement, sinon null. */
export async function posteReconnu(request, kv) {
  if (!kv) return null;
  const m = /^(p1\.([A-Za-z0-9_-]+)\.([0-9a-f]{16})\.(\d{9,12}))\.([A-Za-z0-9_-]{40,60})$/.exec(lireCookie(request));
  if (!m || Number(m[4]) * 1000 < Date.now()) return null;
  if (!egal(await signer(kv, "poste|" + m[1]), m[5])) return null;
  const compte = texteDepuisB64url(m[2]);
  const [fiche, poste] = await Promise.all([
    kv.get("utilisateur:" + compte, { type: "json", cacheTtl: CACHE_S }),
    kv.get(clePoste(compte, m[3]), { type: "json", cacheTtl: CACHE_S }),
  ]);
  return fiche && fiche.etablissement && poste ? { compte, id: m[3], nom: poste.nom, testeur: !!poste.testeur, etablissement: fiche.etablissement.nom || "", arret: etatAbonnement(fiche.etablissement) === "arret" } : null;
}

/** Qui paie la génération : { compte, poste, arret } ; poste vaut "" pour une personne connectée à son compte. */
export async function payeurReconnu(request, kv) {
  const compte = await compteReconnu(request, kv);
  if (compte) return { compte, poste: "", arret: false };
  const p = await posteReconnu(request, kv);
  return p ? { compte: p.compte, poste: p.id, arret: p.arret } : { compte: "", poste: "", arret: false };
}

// Un établissement a payé pour les quatre outils du logiciel PC : ses postes et son directeur entrent aussi dans ExoEduc, encore
// réservé aux testeurs. FluxEduc a sa propre règle : chaque personne doit y être testeur. Un poste dont l'abonnement est terminé entre
// encore : c'est la création qui lui est refusée, avec l'explication (credits.js).
async function etablissementAdmis(request, kv) {
  if (await posteReconnu(request, kv)) return true;
  const email = await compteReconnu(request, kv);
  const fiche = email && (await kv.get("utilisateur:" + email, { type: "json", cacheTtl: CACHE_S }));
  return !!fiche && !!fiche.etablissement && etatAbonnement(fiche.etablissement) !== "arret";
}

// À appeler en tête du fetch() d'un Worker d'application. Renvoie null si l'accès est permis,
// sinon la réponse à renvoyer (page -> renvoi vers numeduc.fr/testeur ou /inscription ; API -> 401).
export async function verifierAcces(request, env) {
  const kv = env.TESTEURS;
  const mode = env.ACCES === "testeurs" ? "testeurs" : await modeAcces(kv);
  if (mode === "tous") return null;
  const inscrits = mode === "inscrits";
  if ((await adminConnecte(request, kv)) || (await (inscrits ? compteReconnu : testeurReconnu)(request, kv))) return null;
  if (!inscrits && (await participantReconnu(request, kv))) return null;
  if (await etablissementAdmis(request, kv)) return null;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify(inscrits
      ? { erreur: "acces_inscrits", message: "Il faut un compte NumEduc gratuit pour utiliser cette application : https://numeduc.fr/inscription" }
      : { erreur: "acces_testeurs", message: "Application réservée aux testeurs NumEduc : inscription sur https://numeduc.fr/testeur" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  // Fichiers (scripts, images...) : seule la page d'entrée renvoie vers l'inscription.
  const accept = request.headers.get("Accept") || "";
  if (request.method === "GET" && !accept.includes("text/html")) {
    return new Response(inscrits ? "Compte NumEduc nécessaire" : "Réservé aux testeurs NumEduc", { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const cible = new URL(inscrits ? "https://numeduc.fr/inscription" : "https://numeduc.fr/testeur");
  cible.searchParams.set("retour", url.origin + url.pathname);
  return new Response(null, { status: 302, headers: { Location: cible.toString(), "Cache-Control": "no-store" } });
}

// ---------------------------------------------------------------- Session administrateur commune
// Arnaud entre son code une seule fois, sur numeduc.fr/admin. Le site pose alors le cookie
// « numeduc_admin » (numeduc.fr et tous ses sous-domaines, 90 jours), signé avec la même clé que le
// cookie testeur. Les applis (ExoEduc, PictoEduc…) le lisent pour afficher et autoriser leurs boutons
// « Supprimer » : elles n'ont plus de champ « code administrateur ».
export const COOKIE_ADMIN = "numeduc_admin";
const DUREE_ADMIN_JOURS = 90;

export async function fabriquerCookieAdmin(kv) {
  const exp = Math.floor(Date.now() / 1000) + DUREE_ADMIN_JOURS * 86400;
  const corps = "v1." + exp;
  const valeur = corps + "." + (await signer(kv, "admin|" + corps));
  return `${COOKIE_ADMIN}=${valeur}; Domain=numeduc.fr; Path=/; Max-Age=${DUREE_ADMIN_JOURS * 86400}; Secure; HttpOnly; SameSite=Lax`;
}

export function effacerCookieAdmin() {
  return `${COOKIE_ADMIN}=; Domain=numeduc.fr; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}

// true si la requête porte une session administrateur valide.
export async function adminConnecte(request, kv) {
  if (!kv) return false;
  const brut = request.headers.get("Cookie") || "";
  let valeur = "";
  for (const part of brut.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === COOKIE_ADMIN) valeur = part.slice(i + 1);
  }
  const m = /^(v1\.(\d{9,12}))\.([A-Za-z0-9_-]{40,60})$/.exec(valeur);
  if (!m || Number(m[2]) * 1000 < Date.now()) return false;
  try {
    return egal(await signer(kv, "admin|" + m[1]), m[3]);
  } catch {
    return false;
  }
}
