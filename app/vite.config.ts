import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/** Moteur d'IA du retrait du fond (onnxruntime-web) : son .wasm est servi par bibli://ort/ (la page est en file://). */
function copierOrt(): Plugin {
  return {
    name: 'copier-ort',
    writeBundle() {
      const dest = resolve(__dirname, 'dist/ui/ort');
      mkdirSync(dest, { recursive: true });
      const f = 'ort-wasm-simd-threaded.jsep.wasm';
      copyFileSync(resolve(__dirname, 'node_modules/onnxruntime-web/dist', f), resolve(dest, f));
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react(), copierOrt()],
  build: {
    outDir: resolve(__dirname, 'dist/ui'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 8000,
  },
});
