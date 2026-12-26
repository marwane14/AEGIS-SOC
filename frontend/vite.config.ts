/// <reference types="vitest/config" />
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPLAYS_DIR = path.resolve(__dirname, '../scenarios/replays');

interface EmbeddedReplaySummary {
  id: string;
  filename: string;
  scenario_id: string | null;
  scenario_name: string | null;
  provider: string | null;
  model: string | null;
  winner: string | null;
  created_at: string | null;
  event_count: number;
}

function readReplaysFromDisk(): {
  manifest: { replays: EmbeddedReplaySummary[] };
  files: { filename: string; content: string }[];
} {
  if (!fs.existsSync(REPLAYS_DIR)) {
    return { manifest: { replays: [] }, files: [] };
  }
  const filenames = fs
    .readdirSync(REPLAYS_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => {
      const aHosp = a.includes('hospital') ? 0 : 1;
      const bHosp = b.includes('hospital') ? 0 : 1;
      if (aHosp !== bHosp) return aHosp - bHosp;
      return a.localeCompare(b);
    });

  const summaries: EmbeddedReplaySummary[] = [];
  const files: { filename: string; content: string }[] = [];

  for (const filename of filenames) {
    const fullPath = path.join(REPLAYS_DIR, filename);
    try {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const id = typeof parsed.id === 'string' ? parsed.id : path.basename(filename, '.json');
      const events = Array.isArray(parsed.events) ? parsed.events : [];
      summaries.push({
        id,
        filename,
        scenario_id: typeof parsed.scenario_id === 'string' ? parsed.scenario_id : null,
        scenario_name: typeof parsed.scenario_name === 'string' ? parsed.scenario_name : null,
        provider: typeof parsed.provider === 'string' ? parsed.provider : null,
        model: typeof parsed.model === 'string' ? parsed.model : null,
        winner: typeof parsed.winner === 'string' ? parsed.winner : null,
        created_at: typeof parsed.created_at === 'string' ? parsed.created_at : null,
        event_count: events.length,
      });
      files.push({ filename: `${id}.json`, content });
    } catch {
      // Skip malformed replay files cleanly
    }
  }

  return { manifest: { replays: summaries }, files };
}

function embedReplaysPlugin(): Plugin {
  return {
    name: 'aegis-embed-replays',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqUrl = (req.url ?? '').split('?')[0];
        if (!reqUrl.startsWith('/replays/')) {
          next();
          return;
        }
        const { manifest, files } = readReplaysFromDisk();
        if (reqUrl === '/replays/manifest.json') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(manifest));
          return;
        }
        const requested = decodeURIComponent(reqUrl.slice('/replays/'.length));
        const match = files.find((f) => f.filename === requested);
        if (match) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(match.content);
          return;
        }
        next();
      });
    },
    generateBundle() {
      const { manifest, files } = readReplaysFromDisk();
      this.emitFile({
        type: 'asset',
        fileName: 'replays/manifest.json',
        source: JSON.stringify(manifest, null, 2),
      });
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: `replays/${file.filename}`,
          source: file.content,
        });
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  base: command === 'build' ? process.env.VITE_BASE_PATH || './' : '/',
  plugins: [react(), tailwindcss(), embedReplaysPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8000',
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
  },
}));
