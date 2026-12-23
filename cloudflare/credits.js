// Crédits par compte NumEduc (fichier commun, recopié tel quel dans les Workers des applications :
// exoeduc, pictoeduc, texteduc ; l'original est numeduc/src/credits.js).
//
// Chaque compte a un nombre de crédits par mois ; une génération en coûte plus ou moins selon l'application.
// Tout se règle sur numeduc.fr/admin/utilisateurs : crédits par mois, prix par application, nom affiché, blocage ou non.
//
// Trois réserves, dépensées dans cet ordre et jamais mélangées :
//   - les crédits du mois  : gratuits, remis à neuf le 1er (heure de Paris), non reportés ;
//   - les crédits offerts  : gratuits, ajoutés ou retirés par l'administrateur, sans date limite ;
//   - les crédits achetés  : pour un futur paiement (rien ne les alimente aujourd'hui).
//
// TextEduc : les crédits sont pris à la création, une fois le prix par document importé (photo, PDF, Word… quel
// que soit le nombre de pages), et au moins une fois. Un import (« lecture ») est noté à 0 crédit ; la création suivante la prend à
// son compte en écrivant son identifiant dans « note », donc un import n'est payé qu'une fois. Un document effacé ou
// remplacé avant la création n'est pas payé.
//
// Une génération se déroule en deux temps :
//   1. ouvrirGeneration() réserve les crédits en UNE transaction : deux clics simultanés ne dépassent jamais le solde ;
//   2. fin(true) valide, fin(false) rend les crédits. Sans nouvelle après 30 minutes (page fermée, panne), ils sont rendus.
// En mode « compter » (défaut), rien n'est jamais refusé. Une panne du compteur ne bloque personne non plus.
//
// Base D1 « numeduc-budget » (lien BUDGET) :
//   credits_reglages    réglages de la page d'administration
//   credits_comptes     solde courant, une ligne par adresse (et « admin » : session administrateur sans compte)
//   credits_mouvements  historique (générations, ajouts, retraits) ; ni contenu, ni adresse IP
import { adminConnecte, compteReconnu } from "./acces-testeurs.js";

/** Ligne des générations faites avec la session administrateur, sans compte connecté. Jamais une adresse. */
export const COMPTE_ADMIN = "admin";

export const REGLAGES_CREDITS = {
  mode: "compter", // "compter" : rien n'est refusé ; "bloquer" : refus quand le solde ne suffit plus
  par_mois: 30,
  prix: { exoeduc: 1, texteduc: 1, pictoeduc: 1, fluxeduc: 3, scan: 1 },
  nom: ["crédit", "crédits"],
};
const DELAI_ABANDON_MS = 30 * 60 * 1000;
const DUREE_LECTURE_MS = 24 * 3600 * 1000; // une lecture jamais utilisée est oubliée après 24 heures

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS credits_reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS credits_comptes (
    compte TEXT PRIMARY KEY, mois TEXT NOT NULL, pris_mois INTEGER NOT NULL DEFAULT 0,
    offerts INTEGER NOT NULL DEFAULT 0, achetes INTEGER NOT NULL DEFAULT 0, maj TEXT NOT NULL)`,
  // d_mois, d_offerts, d_achetes : effet du mouvement sur chaque réserve (négatif = dépensé).
  // hors_credit : ce qui dépassait le solde (mode « compter »). conso : { "source|modèle": [entrée, sortie, unités] }.
  `CREATE TABLE IF NOT EXISTS credits_mouvements (
    id TEXT PRIMARY KEY, compte TEXT NOT NULL, ts TEXT NOT NULL, mois TEXT NOT NULL, type TEXT NOT NULL,
    appli TEXT NOT NULL DEFAULT '', cle TEXT NOT NULL DEFAULT '', statut TEXT NOT NULL, prix INTEGER NOT NULL DEFAULT 0,
    d_mois INTEGER NOT NULL DEFAULT 0, d_offerts INTEGER NOT NULL DEFAULT 0, d_achetes INTEGER NOT NULL DEFAULT 0,
    hors_credit INTEGER NOT NULL DEFAULT 0, conso TEXT NOT NULL DEFAULT '{}', note TEXT NOT NULL DEFAULT '')`,
  "CREATE INDEX IF NOT EXISTS credits_mouvements_compte ON credits_mouvements (compte, ts)",
  "CREATE INDEX IF NOT EXISTS credits_mouvements_ts ON credits_mouvements (ts)",
];
const pretes = new WeakSet();

export async function preparerCredits(db) {
  if (pretes.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  pretes.add(db);
}

export function moisParis(date = new Date()) {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).format(date).slice(0, 7);
}

const entier = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);

export async function lireReglagesCredits(db) {
  const { results } = await db.prepare("SELECT cle, valeur FROM credits_reglages").all();
  const lus = {};
  for (const l of results) { try { lus[l.cle] = JSON.parse(l.valeur); } catch { /* valeur par défaut */ } }
  const d = REGLAGES_CREDITS;
  const prix = { ...d.prix };
  for (const a of Object.keys(prix)) prix[a] = entier(lus.prix && lus.prix[a], 1000) ?? prix[a];
  return {
    mode: lus.mode === "bloquer" ? "bloquer" : d.mode,
    par_mois: entier(lus.par_mois, 100000) ?? d.par_mois,
    prix,
    nom: Array.isArray(lus.nom) && lus.nom.length === 2 && lus.nom.every((n) => typeof n === "string" && n) ? lus.nom : d.nom,
  };
}

/** Ligne du compte présente et au mois courant : à placer en tête de chaque transaction. */
export function ouvrirCompte(db, compte, mois) {
  const ts = new Date().toISOString();
  return [
    db.prepare("INSERT OR IGNORE INTO credits_comptes (compte, mois, maj) VALUES (?, ?, ?)").bind(compte, mois, ts),
    db.prepare("UPDATE credits_comptes SET mois = ?, pris_mois = 0 WHERE compte = ? AND mois < ?").bind(mois, compte, mois),
  ];
}

/** Reporte sur le solde l'effet du mouvement enregistré juste avant (rien s'il a été refusé). */
export function reporter(db, id, compte) {
  return db.prepare(
    `UPDATE credits_comptes SET
       pris_mois = pris_mois - (SELECT d_mois FROM credits_mouvements WHERE id = ?1),
       offerts = offerts + (SELECT d_offerts FROM credits_mouvements WHERE id = ?1),
       achetes = achetes + (SELECT d_achetes FROM credits_mouvements WHERE id = ?1), maj = ?3
     WHERE compte = ?2 AND EXISTS (SELECT 1 FROM credits_mouvements WHERE id = ?1)`,
  ).bind(id, compte, new Date().toISOString());
}

async function reserver(db, { id, compte, mois, appli, cle, prix, parMois, bloquer, type, solde = prix }) {
  const r = await db.batch([
    ...ouvrirCompte(db, compte, mois),
    db.prepare(
      `INSERT INTO credits_mouvements (id, compte, ts, mois, type, appli, cle, statut, prix, d_mois, d_offerts, d_achetes, hors_credit)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'reserve', ?8,
         -MIN(?8, m), -MIN(MAX(0, ?8 - m), o), -MIN(MAX(0, ?8 - m - o), a), MAX(0, ?8 - m - o - a)
       FROM (SELECT MAX(0, ?9 - pris_mois) AS m, offerts AS o, achetes AS a FROM credits_comptes WHERE compte = ?2)
       WHERE ?10 = 0 OR m + o + a >= ?11`,
    ).bind(id, compte, new Date().toISOString(), mois, type, appli, cle, prix, parMois, bloquer ? 1 : 0, solde),
    reporter(db, id, compte),
  ]);
  return r[2].meta.changes > 0;
}

// ---- Lectures de TextEduc en attente d'une création
const EN_ATTENTE = "compte = ?1 AND appli = ?2 AND type = 'lecture' AND statut <> 'rendu' AND note = '' AND ts > ?3";
const depuis = () => new Date(Date.now() - DUREE_LECTURE_MS).toISOString();
const compterLectures = async (db, compte, appli) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM credits_mouvements WHERE ${EN_ATTENTE}`).bind(compte, appli, depuis()).first()).n;
/** Attribue les lectures en attente à une création, en une opération : deux créations simultanées ne les paient pas deux fois. */
const prendreLectures = async (db, id, compte, appli) =>
  (await db.prepare(`UPDATE credits_mouvements SET note = ?4 WHERE ${EN_ATTENTE}`).bind(compte, appli, depuis(), id).run()).meta.changes;
const libererLectures = (db, id) => db.prepare("UPDATE credits_mouvements SET note = '' WHERE type = 'lecture' AND note = ?").bind(id);

const abandonnerLectures = (db, compte, appli) =>
  db.prepare(`UPDATE credits_mouvements SET note = 'abandon' WHERE ${EN_ATTENTE}`).bind(compte, appli, depuis()).run();

/** Rend les crédits d'une réservation, une seule fois. Ceux d'un mois terminé ne reviennent pas sur le mois courant. */
async function rendre(db, id, conso = "{}") {
  await db.batch([
    db.prepare(
      `UPDATE credits_comptes SET
         pris_mois = CASE WHEN credits_comptes.mois = m.mois THEN pris_mois + m.d_mois ELSE pris_mois END,
         offerts = offerts - m.d_offerts, achetes = achetes - m.d_achetes
       FROM credits_mouvements AS m WHERE m.id = ?1 AND m.statut = 'reserve' AND credits_comptes.compte = m.compte`,
    ).bind(id),
    db.prepare("UPDATE credits_mouvements SET statut = 'rendu', conso = ?2 WHERE id = ?1 AND statut = 'reserve'").bind(id, conso),
    libererLectures(db, id),
  ]);
}

async function rendreAbandons(db, compte) {
  const limite = new Date(Date.now() - DELAI_ABANDON_MS).toISOString();
  const { results } = await db.prepare("SELECT id FROM credits_mouvements WHERE compte = ? AND statut = 'reserve' AND ts < ? LIMIT 20").bind(compte, limite).all();
  for (const { id } of results) await rendre(db, id);
}

/** Solde d'un compte à partir de sa ligne (absente : compte neuf). */
export function solde(ligne, reglages, mois = moisParis()) {
  const pris = ligne && ligne.mois === mois ? ligne.pris_mois : 0;
  const offerts = ligne ? ligne.offerts : 0, achetes = ligne ? ligne.achetes : 0;
  const duMois = Math.max(0, reglages.par_mois - pris);
  return { par_mois: reglages.par_mois, reste_mois: duMois, offerts, achetes, reste: duMois + offerts + achetes };
}

/** Ce que voit la personne sur « Mon compte » ; null si le compteur est indisponible. */
export async function creditsDuCompte(env, compte) {
  if (!env.BUDGET || !compte) return null;
  try {
    const db = env.BUDGET, mois = moisParis();
    await preparerCredits(db);
    await rendreAbandons(db, compte);
    const [reglages, ligne, usage] = await Promise.all([
      lireReglagesCredits(db),
      db.prepare("SELECT * FROM credits_comptes WHERE compte = ?").bind(compte).first(),
      db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(prix), 0) AS credits FROM credits_mouvements WHERE compte = ? AND mois = ? AND type = 'generation' AND statut <> 'rendu'").bind(compte, mois).first(),
    ]);
    return { ...solde(ligne, reglages, mois), utilises: usage.credits, generations: usage.n, nom: reglages.nom, prix: reglages.prix, bloque: reglages.mode === "bloquer" };
  } catch (e) {
    console.warn("credits", String(e));
    return null;
  }
}

/** Efface tout ce qui concerne un compte supprimé. */
export async function effacerCredits(env, compte) {
  if (!env.BUDGET || !compte) return;
  await preparerCredits(env.BUDGET);
  await env.BUDGET.batch([
    env.BUDGET.prepare("DELETE FROM credits_mouvements WHERE compte = ?").bind(compte),
    env.BUDGET.prepare("DELETE FROM credits_comptes WHERE compte = ?").bind(compte),
  ]);
}

// ---------------------------------------------------------------- Appel entre applications
// FluxEduc se sert de TextEduc : la fiche est déjà comptée, TextEduc ne doit rien prendre de plus. L'en-tête est
// signé avec la clé commune (reglage:secret), pour qu'on ne puisse pas l'ajouter soi-même et générer sans compter.
export const ENTETE_DEJA_COMPTE = "X-NumEduc-Deja-Compte";

async function signature(kv, donnees) {
  const secret = await kv.get("reglage:secret", { cacheTtl: 60 });
  if (!secret) throw new Error("reglage:secret absent");
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return { cle, octets: new TextEncoder().encode("credits|" + donnees) };
}
export async function laissezPasser(kv) {
  const exp = String(Math.floor(Date.now() / 1000) + 600);
  const { cle, octets } = await signature(kv, exp);
  const s = await crypto.subtle.sign("HMAC", cle, octets);
  return exp + "." + Array.from(new Uint8Array(s), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function dejaCompte(request, kv) {
  const m = /^(\d{9,12})\.([0-9a-f]{64})$/.exec(request.headers.get(ENTETE_DEJA_COMPTE) || "");
  if (!m || Number(m[1]) * 1000 < Date.now()) return false;
  const { cle, octets } = await signature(kv, m[1]);
  return crypto.subtle.verify("HMAC", cle, Uint8Array.from(m[2].match(/../g), (h) => parseInt(h, 16)), octets);
}

// ---------------------------------------------------------------- Une génération

const SANS_COMPTE = { refus: "", noter() {}, async fin() {} };

/** Prix de la prochaine création, à afficher avant ; null si la personne n'est pas connectée ou si le compteur est en panne. */
export async function prixCreation(request, env, appli) {
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return null;
  try {
    const compte = (await compteReconnu(request, kv)) || ((await adminConnecte(request, kv)) ? COMPTE_ADMIN : "");
    if (!compte) return null;
    await preparerCredits(db);
    const [reglages, lectures] = await Promise.all([lireReglagesCredits(db), compterLectures(db, compte, appli)]);
    return { lectures, prix: (reglages.prix[appli] ?? 1) * Math.max(1, lectures), nom: reglages.nom };
  } catch (e) {
    console.warn("credits", String(e));
    return null;
  }
}

/** Document effacé : ses imports ne seront pas payés. */
export async function oublierImports(request, env, appli) {
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return;
  try {
    const compte = (await compteReconnu(request, kv)) || ((await adminConnecte(request, kv)) ? COMPTE_ADMIN : "");
    if (!compte) return;
    await preparerCredits(db);
    await abandonnerLectures(db, compte, appli);
  } catch (e) {
    console.warn("credits", String(e));
  }
}

/**
 * À appeler juste avant de lancer l'IA, une fois la demande vérifiée.
 *   refus            message à afficher si le solde ne suffit pas (mode « bloquer »), sinon ""
 *   noter(source, modele, entree, sortie, unites)   consommation d'un appel d'IA, pour le coût par compte
 *   fin(reussi)      à appeler dans tous les cas : valide ou rend les crédits
 * lecture : document importé avant la création, 0 crédit. « ia » : lu par l'IA, donc refusé si le solde ne permet plus
 * de créer ensuite ; « local » : lu par le navigateur, jamais refusé.
 * nouveau : ce document remplace les précédents, qui ne seront pas payés.
 * avecLectures : création qui paie les lectures en attente (une fois le prix par lecture, au moins une fois).
 * aide : petit service gratuit pour la personne (0 crédit), dont le coût est quand même suivi.
 * Personne non connectée : rien n'est noté. Administrateur : compté sur son compte s'il y est connecté, sinon
 * sur la ligne « admin » ; jamais sur les deux, et jamais bloqué.
 */
export async function ouvrirGeneration(request, env, appli, { aide = false, lecture = "", nouveau = false, avecLectures = false } = {}) {
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return SANS_COMPTE;
  try {
    const admin = await adminConnecte(request, kv);
    const compte = (await compteReconnu(request, kv)) || (admin ? COMPTE_ADMIN : "");
    if (!compte || (await dejaCompte(request, kv))) return SANS_COMPTE;
    await preparerCredits(db);
    await rendreAbandons(db, compte);
    const reglages = await lireReglagesCredits(db);
    const id = crypto.randomUUID();
    if (lecture && nouveau) await abandonnerLectures(db, compte, appli);
    const unite = reglages.prix[appli] ?? 1;
    const lectures = avecLectures ? await prendreLectures(db, id, compte, appli) : lecture ? (await compterLectures(db, compte, appli)) + 1 : 1;
    const aPayer = aide ? 0 : unite * Math.max(1, lectures);
    const prix = lecture ? 0 : aPayer;
    const bloquer = !aide && lecture !== "local" && reglages.mode === "bloquer" && !admin;
    const cle = String(env.COMPTEUR_CLE || "").slice(0, 80);
    if (!(await reserver(db, { id, compte, mois: moisParis(), appli, cle, prix, parMois: reglages.par_mois, bloquer, type: aide ? "aide" : lecture ? "lecture" : "generation", solde: aPayer }))) {
      if (avecLectures) await libererLectures(db, id).run();
      const nom = reglages.nom[aPayer > 1 ? 1 : 0];
      return { ...SANS_COMPTE, refus: `Il ne vous reste pas assez de ${reglages.nom[1]} : ${lecture ? "avec cette lecture, la création en demanderait" : "cette génération en demande"} ${aPayer} ${nom}. Le compteur repart le 1er du mois. Votre solde : https://numeduc.fr/mon-compte` };
    }
    const conso = {};
    let finie = false;
    return {
      refus: "",
      noter(source, modele, entree, sortie, unites) {
        const c = (conso[`${source}|${String(modele).slice(0, 80)}`] ||= [0, 0, 0]);
        [entree, sortie, unites].forEach((v, i) => { c[i] += Math.max(0, Math.round(Number(v) || 0)); });
      },
      async fin(reussi) {
        if (finie) return;
        finie = true;
        try {
          if (reussi) await db.prepare("UPDATE credits_mouvements SET statut = 'fait', conso = ? WHERE id = ? AND statut = 'reserve'").bind(JSON.stringify(conso), id).run();
          else await rendre(db, id, JSON.stringify(conso));
        } catch (e) {
          console.warn("credits", String(e));
        }
      },
    };
  } catch (e) {
    console.warn("credits", String(e));
    return SANS_COMPTE;
  }
}
