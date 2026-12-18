import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function localVerifyEventPlugin() {
  return {
    name: 'oddsync-verify-event-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api/verify-event', async (req, res) => {
        try {
          // @ts-expect-error Arquivo JS ESM serverless compartilhado com a Vercel
          const mod = await import('./api/verify-event.js');
          await mod.default(req, res);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              status: 'unavailable',
              message: err instanceof Error ? err.message : 'Falha na API local.',
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), localVerifyEventPlugin()],
});
