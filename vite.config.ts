import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** En développement, sert les fonctions de /api comme le ferait Vercel. */
function devApi(): Plugin {
  return {
    name: 'docadapt-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/(adapt|ocr|grammaire)\b/);
        if (!m) return next();
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: unknown = raw;
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          /* laissé tel quel, le handler renverra 400 */
        }
        const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
        let code = 200;
        const shim = {
          status(c: number) {
            code = c;
            return shim;
          },
          json(payload: unknown) {
            res.statusCode = code;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(payload));
          },
          setHeader(n: string, v: string) {
            res.setHeader(n, v);
          },
        };
        await mod.default({ method: req.method, headers: req.headers, body }, shim);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Rend MISTRAL_API_KEY etc. (fichier .env.local) visibles des fonctions en dev.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [
      react(),
      devApi(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'NumAdapt – adapter les documents pour les élèves à PAP',
          short_name: 'NumAdapt',
          description: 'Textes à trous, QCM et lecture à voix haute, avec une mise en page adaptée.',
          lang: 'fr',
          start_url: '/',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: '#2f5d8a',
          icons: [
            { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//],
          globPatterns: ['**/*.{js,css,html,svg,png,mjs,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
    ],
    test: { environment: 'node' },
  };
});
