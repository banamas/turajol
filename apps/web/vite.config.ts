/// <reference types="vitest/config" />
/**
 * Сборка веб-клиента. В разработке Vite (:5173) проксирует /api на локальный сервер (:8080),
 * в том числе поток событий SSE (/api/events) — без буферизации, иначе живые обновления «застрянут».
 * В продакшене сервер сам раздаёт содержимое dist/.
 */
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

const API_TARGET = process.env.TZ_API_TARGET ?? 'http://localhost:8080';

const apiProxy: ProxyOptions = {
  target: API_TARGET,
  changeOrigin: false,
  configure(proxy) {
    // SSE: просим сервер не сжимать поток (сжатие копит байты в буфере)…
    proxy.on('proxyReq', (proxyReq, req) => {
      if (req.url?.startsWith('/api/events')) proxyReq.setHeader('accept-encoding', 'identity');
    });
    // …и сразу отдаём заголовки браузеру, чтобы EventSource перешёл в состояние «открыт».
    // Прокси копирует заголовки ответа сразу ПОСЛЕ этого события, поэтому отправляем их
    // на следующем тике: если отправить раньше, браузер не увидит text/event-stream и оборвёт поток.
    proxy.on('proxyRes', (proxyRes, _req, res) => {
      if (!String(proxyRes.headers['content-type'] ?? '').startsWith('text/event-stream')) return;
      proxyRes.headers['cache-control'] = 'no-cache, no-transform';
      proxyRes.headers['x-accel-buffering'] = 'no';
      setImmediate(() => {
        if (!res.headersSent) res.flushHeaders();
      });
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Слушаем все интерфейсы: телефоны жюри открывают приложение водителя по Wi-Fi.
    host: true,
    proxy: { '/api': apiProxy },
  },
  preview: {
    port: 4173,
    host: true,
    proxy: { '/api': apiProxy },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    // Самый большой кусок — карта (MapLibre GL ≈ 0,8 МБ + слои Protomaps + цифровой двойник ≈ 1,2 МБ, 330 КБ gzip).
    // Он грузится лениво, только на экране диспетчера, — предупреждение о нём не несёт смысла.
    chunkSizeWarningLimit: 1300,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
