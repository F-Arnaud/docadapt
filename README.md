# TextEduc

(anciennement NumAdapt ; le dépôt garde le nom « docadapt »)

TextEduc est hébergée chez **Cloudflare** (Workers « texteduc » et « texteduc-app »), comme les autres applis NumEduc.
Les anciens projets Vercel (docadapt.vercel.app, docadapt-zji1.vercel.app) ne servent plus que de secours, en attendant d'être supprimés.

Application web (PWA, utilisable sur ordinateur, tablette et smartphone) pour adapter des documents de cours
pour les élèves ayant un PAP (dyslexie, dysorthographie, dyspraxie, troubles de l'attention…).

## Le parcours

1. **Choisir l'adaptation** dans le menu principal.
2. **Fournir le document** : fichier Word (.docx, .doc), PDF, texte (.txt), photo d'une page, ou texte collé.
   Le texte importé reste modifiable avant l'adaptation.
3. **Obtenir la fiche adaptée**, la retoucher, puis l'**imprimer / enregistrer en PDF** ou l'**exporter en Word**.
   Les fiches avec réponses ont une version élève et un corrigé.

## Les 3 adaptations

| Adaptation | Ce qu'elle fait | IA |
| --- | --- | --- |
| 🧩 Texte à trous | L'IA choisit les mots-clés du cours, qui deviennent des trous. Boîte à mots, première lettre, un seul trou par mot. On touche un mot pour ajouter ou retirer un trou. Bouton « Sans IA » de secours. | oui |
| ✅ QCM et compréhension | Questions à choix multiple et questions ouvertes, texte joint ou non, corrigé. | oui |
| 🔊 Écouter | Lecture à voix haute (tout le texte ou phrase par phrase, vitesse réglable), avec une mise en page aérée : une phrase par ligne, numérotation, alternance de deux couleurs. | non |

Pour toutes les fiches, le panneau **Mise en forme** règle la police (Arial, Verdana, Lexend, OpenDyslexic…),
la taille, l'interlignage et les espacements. Les réglages sont mémorisés sur l'appareil.

## Architecture

- **Front** : React + Vite + TypeScript, PWA installable (`vite-plugin-pwa`).
- **Lecture des fichiers dans le navigateur** : `mammoth` (.docx), `pdfjs-dist` (PDF avec texte).
- **Fonctions serveur** (dossier `api/`), qui gardent la clé Mistral côté serveur. Elles tournent dans le Worker
  Cloudflare (`cloudflare/worker.ts`, qui les adapte), et restent compatibles avec Vercel :
  - `POST /api/ocr` : Mistral OCR (`mistral-ocr-latest`) pour les PDF scannés, les photos et les .doc ;
  - `POST /api/adapt` : modèle de langage Mistral en mode JSON pour le texte à trous et le QCM.
- **Exports** : impression du navigateur (→ PDF) et fichier Word généré avec `docx`.
- **Audio** : synthèse vocale du navigateur (gratuite, aucune donnée envoyée).

Seul le texte du document est envoyé à Mistral (hébergé en Europe), et seulement pour les adaptations avec IA.
N'importez pas de documents contenant des données personnelles d'élèves.
Les fonctions `api/` refusent les requêtes qui ne viennent pas de l'app elle-même (en-tête `Origin`).

## Mise en ligne chez Cloudflare

Un seul Worker (`cloudflare/worker.ts`, réglages dans `wrangler.jsonc`) sert les pages (`dist/`) et l'API, en deux exemplaires :

| Worker | Adresse | Clé Mistral (secret Cloudflare `MISTRAL_API_KEY`) | Testeurs |
| --- | --- | --- | --- |
| texteduc | texteduc.numeduc.fr (version web, liens du site) | « numadapt-web » | oui (espace KV `numeduc-testeurs`) |
| texteduc-app | app-texteduc.numeduc.fr (future version Play Store) | « numadapt-app » | non, reste ouverte |

- Publication automatique : `.github/workflows/publier-cloudflare.yml`, à chaque envoi sur `main`, dès que les secrets GitHub
  `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` sont ajoutés au dépôt (sinon la publication est sautée).
- Publication à la main : `npm run build`, puis `npx wrangler deploy` (web) et `npx wrangler deploy --env app` (Play Store).
- Changer une clé : `npx wrangler secret put MISTRAL_API_KEY` (ajouter `--env app` pour la version Play Store).
- Réglages facultatifs (variables ou secrets) : `MISTRAL_MODEL`, `MISTRAL_QCM_MODEL`, `MISTRAL_GRAMMAR_MODEL`.
- Contrôle testeurs : `cloudflare/acces-testeurs.js` (copie de `numeduc/src/acces-testeurs.js`), interrupteur sur numeduc.fr/testeur-admin.

Limite : un fichier envoyé à l'OCR ne doit pas dépasser environ 3 Mo.

**Retour arrière vers Vercel** (tant que les projets Vercel existent) : `npx wrangler deploy` dans `relais-web/` puis dans
`relais-app/` remet les anciens relais. Tant que `vercel.json` est là, Vercel continue aussi de publier `main`.

### Installer sur smartphone

Ouvrir l'adresse dans Chrome (Android) ou Safari (iPhone), puis « Ajouter à l'écran d'accueil ».

## Intégrer l'app dans une page de votre site

Collez ce code dans votre page (mode HTML de l'éditeur de votre site), en remplaçant l'adresse :

```html
<div style="position:relative;width:100%;max-width:1200px;margin:0 auto;">
  <iframe
    src="https://texteduc.numeduc.fr"
    title="TextEduc – adapter les documents des élèves à PAP"
    style="width:100%;height:85vh;min-height:600px;border:0;border-radius:12px;"
    allow="clipboard-write; camera"
    loading="lazy"
  ></iframe>
</div>
<p><a href="https://texteduc.numeduc.fr" target="_blank" rel="noopener">Ouvrir TextEduc en plein écran</a></p>
```

L'app n'accepte d'être intégrée que sur numeduc.fr (les liens du site mènent à https://texteduc.numeduc.fr) ; pour un autre site, ajouter son adresse à `frame-ancestors` dans `cloudflare/worker.ts`. Elle s'adapte à la largeur
disponible. Dans un cadre, un lien « Plein écran ↗ » apparaît en haut à droite. Sur smartphone, le plein écran
est plus confortable.

## Développement

```bash
npm install
cp .env.example .env.local   # puis renseigner MISTRAL_API_KEY
npm run dev                  # http://localhost:5173 (les fonctions /api tournent aussi en local)
npm test                     # tests unitaires
npm run build
```

## Anciennes adresses

Les dossiers `relais-web/` et `relais-app/` contiennent les anciens relais vers Vercel, gardés seulement pour un retour arrière.

Anciennes adresses (l'appli s'appelait NumAdapt), qui renvoient vers les nouvelles en gardant le chemin ;
les appels `/api` y sont encore relayés pour les applis déjà ouvertes ou installées :

- app-numadapt.numeduc.fr : Worker « numadapt-app », dossier `redirection-numadapt-app/` de ce dépôt ;
- numadapt.numeduc.fr : Worker « numadapt », dossier `numadapt-proxy/` du dépôt numeduc (publié avec le site).

Leurs appels `/api` sont relayés vers texteduc.numeduc.fr / app-texteduc.numeduc.fr (plus vers Vercel).
Publication : `npx wrangler deploy` dans son dossier.
