# DocAdapt

Application web (PWA, utilisable sur ordinateur, tablette et smartphone) pour adapter des documents de cours
pour les élèves ayant un PAP (dyslexie, dysorthographie, dyspraxie, troubles de l'attention…).

## Le parcours

1. **Choisir l'adaptation** dans le menu principal.
2. **Fournir le document** : fichier Word (.docx, .doc), PDF, texte (.txt), photo d'une page, ou texte collé.
   Le texte importé reste modifiable avant l'adaptation.
3. **Obtenir la fiche adaptée**, la retoucher, puis l'**imprimer / enregistrer en PDF** ou l'**exporter en Word**.
   Les fiches avec réponses ont une version élève et un corrigé.

## Les 5 adaptations

| Adaptation | Ce qu'elle fait | IA |
| --- | --- | --- |
| 🧩 Texte à trous | L'IA choisit les mots-clés du cours, qui deviennent des trous. Boîte à mots, première lettre, un seul trou par mot. On touche un mot pour ajouter ou retirer un trou. Bouton « Sans IA » de secours. | oui |
| 🎧 Dictée à trous | L'IA rédige une dictée originale à partir du document, selon le niveau (CP → lycée), la longueur, le nombre de trous et les points à travailler. Lecture à voix haute (texte entier ou phrase par phrase, en groupes de souffle, vitesse réglable). | oui |
| ✅ QCM et compréhension | Questions à choix multiple et questions ouvertes, texte joint ou non, corrigé. | oui |
| 🖍️ Mots importants et définitions | Mots importants en gras, définitions surlignées en jaune. On touche un mot pour le mettre en gras ou l'enlever. | oui |
| ↕️ Texte aéré | Une phrase par ligne, numérotation, alternance de deux couleurs, lecture à voix haute. | non |

Pour toutes les fiches, le panneau **Mise en forme** règle la police (Arial, Verdana, Lexend, OpenDyslexic…),
la taille, l'interlignage et les espacements. Les réglages sont mémorisés sur l'appareil.

## Architecture

- **Front** : React + Vite + TypeScript, PWA installable (`vite-plugin-pwa`).
- **Lecture des fichiers dans le navigateur** : `mammoth` (.docx), `pdfjs-dist` (PDF avec texte).
- **Fonctions serveur Vercel** (dossier `api/`), qui gardent la clé Mistral côté serveur :
  - `POST /api/ocr` : Mistral OCR (`mistral-ocr-latest`) pour les PDF scannés, les photos et les .doc ;
  - `POST /api/adapt` : modèle de langage Mistral en mode JSON pour les adaptations 1 à 4.
- **Exports** : impression du navigateur (→ PDF) et fichier Word généré avec `docx`.
- **Audio** : synthèse vocale du navigateur (gratuite, aucune donnée envoyée).

Seul le texte du document est envoyé à Mistral (hébergé en Europe), et seulement pour les adaptations avec IA.
N'importez pas de documents contenant des données personnelles d'élèves.

## Mise en ligne automatique depuis GitHub (recommandé)

Le workflow `.github/workflows/deploy.yml` met l'app en ligne sur Vercel à chaque mise à jour de `main`.
À faire une seule fois :

1. Sur [vercel.com/account/tokens](https://vercel.com/account/tokens) (connexion avec GitHub ou Google),
   créer un jeton (« Create Token », portée : votre compte, expiration au choix).
2. Sur GitHub, dans **Settings → Secrets and variables → Actions → New repository secret**, créer :
   - `VERCEL_TOKEN` : le jeton Vercel ;
   - `MISTRAL_API_KEY` : la clé API Mistral ;
   - `APP_ACCESS_CODE` (facultatif, conseillé) : un code à saisir dans ⚙️ Réglages de l'app.
3. Onglet **Actions → Mise en ligne (Vercel) → Run workflow**. L'adresse de l'app s'affiche dans le résumé
   du workflow (par ex. `https://docadapt.vercel.app`).

## Mise en ligne manuelle sur Vercel

1. Créer un compte sur [vercel.com](https://vercel.com) et importer le dépôt GitHub `docadapt`
   (Vercel détecte Vite tout seul).
2. Dans **Settings → Environment Variables**, ajouter :
   - `MISTRAL_API_KEY` : votre clé, créée sur [console.mistral.ai](https://console.mistral.ai) ;
   - `MISTRAL_MODEL` (facultatif) : `mistral-large-latest` par défaut, `mistral-small-latest` coûte moins cher ;
   - `APP_ACCESS_CODE` (facultatif, conseillé) : un code à saisir dans ⚙️ Réglages de l'app,
     pour que personne d'autre n'utilise votre clé.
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
    title="DocAdapt – adapter les documents des élèves à PAP"
    style="width:100%;height:85vh;min-height:600px;border:0;border-radius:12px;"
    allow="clipboard-write; camera"
    loading="lazy"
  ></iframe>
</div>
<p><a href="https://docadapt.vercel.app" target="_blank" rel="noopener">Ouvrir DocAdapt en plein écran</a></p>
```

L'app autorise l'intégration depuis n'importe quel site (`frame-ancestors *`) et s'adapte à la largeur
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
