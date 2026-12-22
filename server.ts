import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ttsHandler from './api/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  // Mount the exact same serverless handler used by Vercel at /api/tts
  app.get('/api/tts', (req, res) => {
    void ttsHandler(req, res);
  });

  // Serve single-file app.html directly for view and download
  app.get('/app.html', (_req, res) => {
    const appHtmlPath = path.resolve(__dirname, 'app.html');
    if (fs.existsSync(appHtmlPath)) {
      res.sendFile(appHtmlPath);
    } else {
      res.status(404).send('app.html not found');
    }
  });

  app.get('/download/app.html', (_req, res) => {
    const appHtmlPath = path.resolve(__dirname, 'app.html');
    if (fs.existsSync(appHtmlPath)) {
      res.download(appHtmlPath, 'app.html');
    } else {
      res.status(404).send('app.html not found');
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Prevent @vite/client from opening a failing HMR WebSocket in disabled-HMR middleware mode
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */',
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(code);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        next();
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
