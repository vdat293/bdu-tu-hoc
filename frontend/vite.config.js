import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

// Docker build context excludes .git, so the build id cannot be a git SHA.
// A timestamp keeps each image distinct; CI/VPS can pin BUILD_ID explicitly.
const BUILD_ID = String(process.env.BUILD_ID || '').trim() || new Date().toISOString().replace(/\D/g, '').slice(0, 14);

// Stamps the build id into the SPA document (meta + legacy stylesheet URLs) and
// emits frontend/dist/build.json so Nginx (/api/version) exposes it cleanly.
function buildMetaPlugin() {
  return {
    name: 'bdu-build-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const withMeta = html
        .replace(/<meta name="bdu-build"[^>]*>\s*/i, '')
        .replace('</head>', `  <meta name="bdu-build" content="${BUILD_ID}" />\n</head>`);
      return withMeta.replace(/(\/css\/[^"']+?\.css)(\?v=[^"']*)?(?=["'])/g, `$1?v=${BUILD_ID}`);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build.json',
        source: `${JSON.stringify({ result: true, build_id: BUILD_ID })}\n`
      });
    }
  };
}

function devStaticRewritePlugin() {
  return {
    name: 'bdu-dev-static-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const rawUrl = req.url || '';
        const [pathname, search = ''] = rawUrl.split('?');
        const suffix = search ? `?${search}` : '';

        if ((pathname === '/admin-tool' || pathname === '/admin-tool/') && fs.existsSync(path.join(currentDir, 'public/admin-tool.html'))) {
          req.url = `/admin-tool.html${suffix}`;
        } else if ((pathname === '/admin' || pathname.startsWith('/admin/')) && !path.extname(pathname)) {
          req.url = `/admin.html${suffix}`;
        }
        next();
      });
    }
  };
}

function examRoutePlugin() {
  function configure(server) {
    server.middlewares.use((req, res, next) => {
      const url = req.url || '';
      const pathname = url.split('?', 1)[0];
      const search = url.slice(pathname.length);
      if (/^\/(?:learning\/INF(?:0983|1073)\/)?mo-phong\/?$/i.test(pathname) ||
          /^\/(?:learning\/)?mo-phong\/INF0983\/?$/i.test(pathname)) {
        res.writeHead(302, { Location: '/learning/mo-phong' + search });
        return res.end();
      }
      if (/^\/learning\/mo-phong\/?$/i.test(pathname)) {
        req.url = `/inf0983-exam.html${search}`;
      }
      next();
    });
  }
  return { name: 'bdu-exam-route', configureServer: configure, configurePreviewServer: configure };
}

export default defineConfig(({ command }) => ({
  root: currentDir,
  plugins: [react(), buildMetaPlugin(), devStaticRewritePlugin(), examRoutePlugin()],
  publicDir: 'public',
  define: { __BUILD_ID__: JSON.stringify(command === 'build' ? BUILD_ID : '') },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'app-assets',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        main: path.resolve(currentDir, 'index.html'),
        admin: path.resolve(currentDir, 'admin.html'),
        exam: path.resolve(currentDir, 'inf0983-exam.html')
      },
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          query: ['@tanstack/react-query'],
          charts: ['chart.js']
        }
      }
    }
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/media': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/deploy': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '^/nor/jqk123(?:[?]|$)': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/ws': { target: 'ws://127.0.0.1:3000', ws: true, changeOrigin: false }
    }
  }
}));
