# TextEduc

(anciennement NumAdapt ; le dépôt et les projets Vercel gardent le nom « docadapt »)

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
- **Fonctions serveur Vercel** (dossier `api/`), qui gardent la clé Mistral côté serveur :
  - `POST /api/ocr` : Mistral OCR (`mistral-ocr-latest`) pour les PDF scannés, les photos et les .doc ;
  - `POST /api/adapt` : modèle de langage Mistral en mode JSON pour le texte à trous et le QCM.
- **Exports** : impression du navigateur (→ PDF) et fichier Word généré avec `docx`.
- **Audio** : synthèse vocale du navigateur (gratuite, aucune donnée envoyée).

Seul le texte du document est envoyé à Mistral (hébergé en Europe), et seulement pour les adaptations avec IA.
N'importez pas de documents contenant des données personnelles d'élèves.
Les fonctions `api/` refusent les requêtes qui ne viennent pas de l'app elle-même (en-tête `Origin`).

## Mise en ligne sur Vercel

1. Créer un compte sur [vercel.com](https://vercel.com) et importer le dépôt GitHub `docadapt`
   (le fichier `vercel.json` règle Vite automatiquement). Ensuite, chaque mise à jour de `main` est remise en ligne toute seule.
2. Dans **Settings → Environment Variables**, ajouter :
   - `MISTRAL_API_KEY` : votre clé, créée sur [console.mistral.ai](https://console.mistral.ai) ;
   - `MISTRAL_MODEL` (facultatif) : `mistral-large-latest` par défaut, `mistral-small-latest` coûte moins cher ;
3. Redéployer. L'app est disponible à l'adresse donnée par Vercel (par ex. `https://docadapt.vercel.app`).

Limite : un fichier envoyé à l'OCR ne doit pas dépasser environ 3 Mo (limite de Vercel).

### Installer sur smartphone

Ouvrir l'adresse dans Chrome (Android) ou Safari (iPhone), puis « Ajouter à l'écran d'accueil ».

## Intégrer l'app dans une page de votre site

Collez ce code dans votre page (mode HTML de l'éditeur de votre site), en remplaçant l'adresse :

```html
<div style="position:relative;width:100%;max-width:1200px;margin:0 auto;">
  <iframe
    src="https://docadapt.vercel.app"
    title="TextEduc – adapter les documents des élèves à PAP"
    style="width:100%;height:85vh;min-height:600px;border:0;border-radius:12px;"
    allow="clipboard-write; camera"
    loading="lazy"
  ></iframe>
</div>
<p><a href="https://docadapt.vercel.app" target="_blank" rel="noopener">Ouvrir TextEduc en plein écran</a></p>
```

L'app n'accepte d'être intégrée que sur numeduc.fr (les liens du site mènent à https://texteduc.numeduc.fr) ; pour un autre site, ajouter son adresse à `frame-ancestors` dans `vercel.json`. Elle s'adapte à la largeur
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

## Adresses : texteduc.numeduc.fr et app-texteduc.numeduc.fr

Deux Workers Cloudflare relaient l'appli Vercel sous une adresse numeduc.fr (même code : `relais-app/worker.js`) :

| Dossier | Worker | Adresse | Projet Vercel relayé |
| --- | --- | --- | --- |
| `relais-web/` | texteduc | texteduc.numeduc.fr (version web, liens du site) | docadapt (clé « numadapt-web ») |
| `relais-app/` | texteduc-app | app-texteduc.numeduc.fr (future version Play Store) | docadapt-zji1 (clé « numadapt-app ») |

Anciennes adresses (l'appli s'appelait NumAdapt), qui renvoient vers les nouvelles en gardant le chemin ;
les appels `/api` y sont encore relayés pour les applis déjà ouvertes ou installées :

- app-numadapt.numeduc.fr : Worker « numadapt-app », dossier `redirection-numadapt-app/` de ce dépôt ;
- numadapt.numeduc.fr : Worker « numadapt », dossier `numadapt-proxy/` du dépôt numeduc (publié avec le site).

Publication d'un Worker : `npx wrangler deploy` dans son dossier (indépendant de la publication Vercel).
