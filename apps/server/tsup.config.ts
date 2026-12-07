import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Общий пакет — исходники TypeScript, вшиваем его в сборку.
  noExternal: ['@tz/shared'],
});
