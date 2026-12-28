// Crédits par compte NumEduc (fichier commun, recopié tel quel dans les Workers des applications :
// exoeduc, pictoeduc, texteduc ; l'original est numeduc/src/credits.js).
//
// Chaque compte reçoit des crédits gratuits une seule fois, à l'inscription (Arnaud, 26/12/2026) ; une génération en coûte plus ou moins selon l'application.
// Tout se règle sur numeduc.fr/admin/utilisateurs : crédits à l'inscription, prix par application, nom affiché, blocage ou non.
//
// Trois réserves, dépensées dans cet ordre et jamais mélangées :
//   - les crédits de l'inscription : gratuits, donnés une fois, sans date limite ;
//   - les crédits offerts  : gratuits, ajoutés ou retirés par l'administrateur, sans date limite ;
//   - les crédits achetés  : crédits d'un établissement, compris dans son année ou rechargés (src/offres.js).
//
// TextEduc : la personne valide ses documents (photo, PDF, Word…), chacun prend le prix, multiplié par
// le nombre de tranches de 5 pages entamées pour un PDF ; la première création qui suit est comprise. Sans document, la création prend le prix (Arnaud, 23/12/2026).
// La création prend les documents à son compte en écrivant son identifiant dans leur « note » : ils ne servent qu'une fois.
//
// Une génération se déroule en deux temps :
//   1. ouvrirGeneration() réserve les crédits en UNE transaction : deux clics simultanés ne dépassent jamais le solde ;
//   2. fin(true) valide, fin(false) rend les crédits. Sans nouvelle après 30 minutes (page fermée, panne), ils sont rendus.
// En mode « compter » (défaut), rien n'est jamais refusé, sauf aux postes d'un compte établissement (logiciel PC). Une panne du compteur ne bloque personne non plus.
//
// Base D1 « numeduc-budget » (lien BUDGET) :
//   credits_reglages    réglages de la page d'administration
//   credits_comptes     solde courant, une ligne par adresse (et « admin » : session administrateur sans compte)
//                       gratuits : reçus à l'inscription ; pris_mois : ce qui en est dépensé, tous mois confondus (nom d'origine)
//   credits_mouvements  historique (générations, ajouts, retraits) ; ni contenu, ni adresse IP
//   credits_postes      pour un compte établissement, la personne à l'origine d'un mouvement (son identifiant, jamais son nom)
import { adminConnecte, compteEnFormation, payeurReconnu } from "./acces-testeurs.js";

/** Ligne des générations faites avec la session administrateur, sans compte connecté. Jamais une adresse. */
export const COMPTE_ADMIN = "admin";

export const REGLAGES_CREDITS = {
  mode: "compter", // "compter" : rien n'est refusé ; "bloquer" : refus quand le solde ne suffit plus
  inscription: 30, // un changement ne vaut que pour les comptes ouverts ensuite
  prix: { exoeduc: 1, texteduc: 1, pictoeduc: 1, fluxeduc: 3, scan: 1, grammaire: 1 },
  nom: ["crédit", "crédits"],
};
const DELAI_ABANDON_MS = 30 * 60 * 1000;
// Services gratuits (textes courts, photos de FluxEduc) : plafond sur 24 heures par compte et par clé de
// comptage, contre les robots seulement.
export const AIDES_PAR_JOUR = 1000;
// Option payée une fois, puis servie en plusieurs appels (grammaire de TextEduc) : une panne se reprend sans payer pendant 24 heures.
const DUREE_OPTION_MS = 24 * 3600 * 1000;
const DUREE_DOCUMENTS_MS = 7 * 24 * 3600 * 1000; // la création est comprise pendant 7 jours après la validation

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS credits_reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS credits_comptes (
    compte TEXT PRIMARY KEY, mois TEXT NOT NULL, gratuits INTEGER NOT NULL DEFAULT 30, pris_mois INTEGER NOT NULL DEFAULT 0,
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
  "CREATE TABLE IF NOT EXISTS credits_postes (id TEXT PRIMARY KEY, compte TEXT NOT NULL, poste TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS credits_postes_compte ON credits_postes (compte)",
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
    inscription: entier(lus.inscription, 100000) ?? d.inscription,
    prix,
    nom: Array.isArray(lus.nom) && lus.nom.length === 2 && lus.nom.every((n) => typeof n === "string" && n) ? lus.nom : d.nom,
  };
}

/** Donne ses crédits gratuits à un compte neuf, sans effet sur un compte existant : à placer en tête de chaque transaction. */
export function ouvrirCompte(db, compte, gratuits) {
  return db.prepare("INSERT OR IGNORE INTO credits_comptes (compte, mois, gratuits, maj) VALUES (?, ?, ?, ?)").bind(compte, moisParis(), gratuits, new Date().toISOString());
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

export async function reserver(db, { id, compte, mois, appli, cle, prix, gratuits, bloquer, type, plafond = 0, note = "", poste = "" }) {
  const r = await db.batch([
    ouvrirCompte(db, compte, gratuits),
    db.prepare(
      `INSERT INTO credits_mouvements (id, compte, ts, mois, type, appli, cle, statut, prix, d_mois, d_offerts, d_achetes, hors_credit, note)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'reserve', ?8,
         -MIN(?8, m), -MIN(MAX(0, ?8 - m), o), -MIN(MAX(0, ?8 - m - o), a), MAX(0, ?8 - m - o - a), ?12
       FROM (SELECT MAX(0, gratuits - pris_mois) AS m, offerts AS o, achetes AS a FROM credits_comptes WHERE compte = ?2)
       WHERE (?9 = 0 OR m + o + a >= ?8)
         AND (?10 = 0 OR (SELECT COUNT(*) FROM credits_mouvements WHERE compte = ?2 AND type = ?5 AND cle = ?7 AND ts > ?11) < ?10)`,
    ).bind(id, compte, new Date().toISOString(), mois, type, appli, cle, prix, bloquer ? 1 : 0, plafond, new Date(Date.now() - 24 * 3600 * 1000).toISOString(), note),
    reporter(db, id, compte),
    ...(poste ? [db.prepare("INSERT INTO credits_postes (id, compte, poste) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM credits_mouvements WHERE id = ?1)").bind(id, compte, poste)] : []),
  ]);
  return r[1].meta.changes > 0;
}

// ---- Documents de TextEduc validés, en attente de leur création
const EN_ATTENTE = "compte = ?1 AND appli = ?2 AND type = 'document' AND statut = 'fait' AND note = '' AND ts > ?3";
const depuis = () => new Date(Date.now() - DUREE_DOCUMENTS_MS).toISOString();
/** Attribue les documents en attente à une création, en une opération : de deux créations simultanées, une seule est comprise. */
const prendreDocuments = async (db, id, compte, appli) =>
  (await db.prepare(`UPDATE credits_mouvements SET note = ?4 WHERE ${EN_ATTENTE}`).bind(compte, appli, depuis(), id).run()).meta.changes > 0;
const libererDocuments = (db, id) => db.prepare("UPDATE credits_mouvements SET note = '' WHERE type = 'document' AND note = ?").bind(id);

/** Ajoute des crédits achetés, une seule fois par id. */
export async function ajouterAchat(db, { id, compte, credits, gratuits, note }) {
  await preparerCredits(db);
  if (await db.prepare("SELECT 1 FROM credits_mouvements WHERE id = ?").bind(id).first()) return;
  await db.batch([
    ouvrirCompte(db, compte, gratuits),
    db.prepare("INSERT INTO credits_mouvements (id, compte, ts, mois, type, statut, d_achetes, note) VALUES (?, ?, ?, ?, 'achat', 'fait', ?, ?)")
      .bind(id, compte, new Date().toISOString(), moisParis(), credits, note),
    reporter(db, id, compte),
  ]);
}

/** Rend les crédits d'une réservation, une seule fois. */
export async function rendre(db, id, conso = "{}") {
  await db.batch([
    db.prepare(
      `UPDATE credits_comptes SET
         pris_mois = pris_mois + m.d_mois,
         offerts = offerts - m.d_offerts, achetes = achetes - m.d_achetes
       FROM credits_mouvements AS m WHERE m.id = ?1 AND m.statut = 'reserve' AND credits_comptes.compte = m.compte`,
    ).bind(id),
    db.prepare("UPDATE credits_mouvements SET statut = 'rendu', conso = ?2 WHERE id = ?1 AND statut = 'reserve'").bind(id, conso),
    libererDocuments(db, id),
  ]);
}

/** Générations interrompues depuis plus de 30 minutes. À appeler avant tout affichage d'un solde, pour que tous donnent le même. */
export async function rendreAbandons(db, compte = null) {
  const limite = new Date(Date.now() - DELAI_ABANDON_MS).toISOString();
  const { results } = await db.prepare("SELECT id FROM credits_mouvements WHERE (?1 IS NULL OR compte = ?1) AND statut = 'reserve' AND ts < ?2 LIMIT 20").bind(compte, limite).all();
  for (const { id } of results) await rendre(db, id);
}

/** Solde d'un compte à partir de sa ligne (absente : compte neuf). */
export function solde(ligne, reglages) {
  const gratuits = ligne ? ligne.gratuits : reglages.inscription;
  const offerts = ligne ? ligne.offerts : 0, achetes = ligne ? ligne.achetes : 0;
  const resteGratuits = Math.max(0, gratuits - (ligne ? ligne.pris_mois : 0));
  return { gratuits, reste_gratuits: resteGratuits, offerts, achetes, reste: resteGratuits + offerts + achetes };
}

/** Ce que voit la personne sur « Mon compte » ; null si le compteur est indisponible. */
export async function creditsDuCompte(env, compte) {
  if (!env.BUDGET || !compte) return null;
  try {
    const db = env.BUDGET, mois = moisParis();
    await preparerCredits(db);
    await rendreAbandons(db, compte);
    const [illimite, reglages, ligne, usage] = await Promise.all([
      compteEnFormation(env.TESTEURS, compte),
      lireReglagesCredits(db),
      db.prepare("SELECT * FROM credits_comptes WHERE compte = ?").bind(compte).first(),
      db.prepare("SELECT COALESCE(SUM(type = 'generation'), 0) AS n, COALESCE(SUM(prix), 0) AS credits FROM credits_mouvements WHERE compte = ? AND mois = ? AND type IN ('generation', 'document', 'option') AND statut <> 'rendu'").bind(compte, mois).first(),
    ]);
    return { ...solde(ligne, reglages), utilises: usage.credits, generations: usage.n, nom: reglages.nom, prix: reglages.prix, bloque: reglages.mode === "bloquer" && !illimite, illimite };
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
    env.BUDGET.prepare("DELETE FROM credits_postes WHERE compte = ?").bind(compte),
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

/**
 * Prix à afficher avant de valider des documents ou de créer ; null si personne n'est connecté ou en cas de panne.
 * illimite : participant à une formation, prix 0. comprise : la prochaine création est déjà payée. reste : solde total, seulement s'il peut bloquer la personne.
 */
export async function prixAppli(request, env, appli) {
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return null;
  try {
    const admin = await adminConnecte(request, kv);
    const compte = (await payeurReconnu(request, kv)).compte || (admin ? COMPTE_ADMIN : "");
    if (!compte) return null;
    await preparerCredits(db);
    await rendreAbandons(db, compte);
    const [illimite, reglages, ligne, attente] = await Promise.all([
      compteEnFormation(kv, compte),
      lireReglagesCredits(db),
      db.prepare("SELECT * FROM credits_comptes WHERE compte = ?").bind(compte).first(),
      db.prepare(`SELECT COUNT(*) AS n FROM credits_mouvements WHERE ${EN_ATTENTE}`).bind(compte, appli, depuis()).first(),
    ]);
    const bloque = reglages.mode === "bloquer" && !admin && !illimite;
    return { prix: illimite ? 0 : reglages.prix[appli] ?? 1, nom: reglages.nom, ...(appli === "texteduc" && { grammaire: illimite ? 0 : reglages.prix.grammaire }), ...(illimite && { illimite }), comprise: attente.n > 0, reste: bloque ? solde(ligne, reglages).reste : null };
  } catch (e) {
    console.warn("credits", String(e));
    return null;
  }
}

/**
 * À appeler juste avant de lancer l'IA, une fois la demande vérifiée.
 *   refus            message à afficher si le solde ne suffit pas (mode « bloquer »), sinon ""
 *   noter(source, modele, entree, sortie, unites)   consommation d'un appel d'IA, pour le coût par compte
 *   fin(reussi)      à appeler dans tous les cas : valide ou rend les crédits
 * document : document validé avant la création, au prix de l'application ; noté à part, ce n'est pas une génération.
 * quantite : multiplie le prix (tranches de 5 pages d'un document, pages d'un texte).
 * option : supplément choisi par la personne (« grammaire »), à son propre prix ; noté à part, ce n'est pas une génération.
 *   Rend aussi son id, à passer à optionPayee ; contenance : quantité (de mots) qu'elle peut servir en tout.
 * avecDocuments : création comprise si des documents viennent d'être validés, au prix normal sinon.
 * aide : petit service gratuit pour la personne (0 crédit), dont le coût est quand même suivi ; aidesMax appels au plus sur 24 heures.
 * Participant à une formation : tout est noté, au prix de 0, donc son solde ne bouge pas et ne le bloque jamais.
 * Personne non connectée : rien n'est noté. Administrateur : compté sur son compte s'il y est connecté, sinon
 * sur la ligne « admin » ; jamais sur les deux, et jamais bloqué.
 */
export async function ouvrirGeneration(request, env, appli, { aide = false, aidesMax = AIDES_PAR_JOUR, document = false, quantite = 1, option = "", contenance = 0, avecDocuments = false } = {}) {
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return SANS_COMPTE;
  try {
    const admin = await adminConnecte(request, kv);
    const payeur = await payeurReconnu(request, kv);
    const compte = payeur.compte || (admin ? COMPTE_ADMIN : "");
    if (!compte || (await dejaCompte(request, kv))) return SANS_COMPTE;
    if (payeur.arret) return { ...SANS_COMPTE, refus: "L’abonnement de votre établissement est terminé. Vos fiches et vos crédits sont gardés : prévenez votre directeur." };
    await preparerCredits(db);
    await rendreAbandons(db, compte);
    const reglages = await lireReglagesCredits(db);
    const id = crypto.randomUUID();
    const comprise = avecDocuments && (await prendreDocuments(db, id, compte, appli));
    const prix = aide || comprise || (await compteEnFormation(kv, compte)) ? 0 : (reglages.prix[option || appli] ?? 1) * quantite;
    // Un établissement paie ses crédits : à zéro, ses postes sont toujours refusés, même en mode « compter ».
    const bloquer = !aide && ((reglages.mode === "bloquer" && !admin) || !!payeur.poste);
    const cle = String(env.COMPTEUR_CLE || "").slice(0, 80);
    if (!(await reserver(db, { id, compte, mois: moisParis(), appli, cle, prix, gratuits: reglages.inscription, bloquer, type: aide ? "aide" : document ? "document" : option ? "option" : "generation", plafond: aide && !admin ? aidesMax : 0, note: option ? String(contenance) : "", poste: payeur.poste }))) {
      if (aide) return { ...SANS_COMPTE, refus: "Ce service gratuit a été très utilisé avec votre compte ces dernières 24 heures. Réessayez demain, ou écrivez-nous : https://numeduc.fr/contact" };
      const nom = reglages.nom[prix > 1 ? 1 : 0];
      const ligne = await db.prepare("SELECT gratuits, pris_mois, offerts, achetes FROM credits_comptes WHERE compte = ?").bind(compte).first();
      if (payeur.poste) return { ...SANS_COMPTE, refus: `Votre établissement n’a plus assez de ${reglages.nom[1]}. Prévenez votre directeur : il peut recharger quand il le souhaite.` };
      if (solde(ligne, reglages).reste <= 0) return { ...SANS_COMPTE, refus: `Vous n’avez plus de ${reglages.nom[1]}. Votre solde : https://numeduc.fr/mon-compte` };
      return { ...SANS_COMPTE, refus: `Il ne vous reste pas assez de ${reglages.nom[1]} : ${document ? "ce document" : option ? "cette option" : "cette génération"} en demande ${prix} ${nom}. Votre solde : https://numeduc.fr/mon-compte` };
    }
    const conso = {};
    let finie = false;
    return {
      refus: "",
      id,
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

/**
 * À appeler avant chaque appel d'une option déjà payée (ouvrirGeneration avec « option », sans appeler fin).
 * unites : quantité demandée par cet appel, retirée de la contenance payée.
 *   refus      message si l'option n'a pas été payée par cette personne, est trop ancienne ou a déjà tout servi
 *   echec()    l'appel n'a rien donné : sa quantité est remise
 *   servie()   un premier résultat est arrivé : le prix est définitivement pris
 *   annuler()  rien n'a été servi : rend les crédits (sans effet après servie). Sans nouvelle, ils sont rendus après 30 minutes.
 * Personne non connectée, ou compteur en panne : rien n'est vérifié, comme pour une génération.
 */
export async function optionPayee(request, env, id, unites = 0) {
  const libre = { refus: "", async echec() {}, async servie() {}, async annuler() {} };
  const db = env.BUDGET, kv = env.TESTEURS;
  if (!db || !kv) return libre;
  try {
    const compte = (await payeurReconnu(request, kv)).compte || ((await adminConnecte(request, kv)) ? COMPTE_ADMIN : "");
    if (!compte || (await dejaCompte(request, kv))) return libre;
    await preparerCredits(db);
    // La note du mouvement garde la quantité qui reste à servir.
    const retirer = (n) => db.prepare(
      `UPDATE credits_mouvements SET note = CAST(CAST(note AS INTEGER) - ?4 AS TEXT)
       WHERE id = ?1 AND compte = ?2 AND type = 'option' AND statut <> 'rendu' AND ts > ?3 AND CAST(note AS INTEGER) >= ?4`,
    ).bind(String(id || ""), compte, new Date(Date.now() - DUREE_OPTION_MS).toISOString(), n).run();
    const r = await retirer(unites);
    if (!r.meta.changes) return { ...libre, refus: "Cette analyse n’est plus ouverte : relancez-la." };
    return {
      refus: "",
      echec: () => retirer(-unites).catch((e) => console.warn("credits", String(e))),
      servie: () => db.prepare("UPDATE credits_mouvements SET statut = 'fait' WHERE id = ? AND statut = 'reserve'").bind(id).run().catch((e) => console.warn("credits", String(e))),
      annuler: () => rendre(db, id),
    };
  } catch (e) {
    console.warn("credits", String(e));
    return libre;
  }
}
