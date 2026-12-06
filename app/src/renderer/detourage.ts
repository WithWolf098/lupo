// Retrait du fond en local. Modèles téléchargés au premier usage par Lupo :
// « rapide » = U²-Netp (Apache-2.0, 5 Mo), dans l'interface avec onnxruntime-web (WebGPU si possible, sinon processeur) ;
// « haute » = BiRefNet lite (MIT, 224 Mo), dans le processus principal avec onnxruntime-node (trop gros pour le wasm).
// Licences compatibles avec un logiciel vendu.
import type { InferenceSession } from 'onnxruntime-web';
import type { QualiteDetourage } from '../shared/api';
import { api } from './api';
import { t } from './i18n';

type Ort = typeof import('onnxruntime-web');
let ort: Promise<Ort> | null = null;
let sessionRapide: Promise<InferenceSession> | null = null;

const PARAMS: Record<QualiteDetourage, { taille: number; moyenne: number[]; ecart: number[]; minMax: boolean }> = {
  rapide: { taille: 320, moyenne: [0.485, 0.456, 0.406], ecart: [0.229, 0.224, 0.225], minMax: true },
  haute: { taille: 1024, moyenne: [0.485, 0.456, 0.406], ecart: [0.229, 0.224, 0.225], minMax: false },
};

function chargerOrt(): Promise<Ort> {
  ort ??= import('onnxruntime-web').then((o) => {
    o.env.wasm.wasmPaths = { wasm: 'bibli://ort/ort-wasm-simd-threaded.jsep.wasm' };
    o.env.wasm.numThreads = 1; // pas de SharedArrayBuffer dans la fenêtre
    o.env.logLevel = 'error';
    return o;
  });
  return ort;
}

/** La carte graphique n'a pas su faire tourner le petit modèle : processeur seulement. */
let sansGpu = false;

/** Télécharge le modèle s'il manque (message d'étape pendant ce temps). */
async function preparer(q: QualiteDetourage, etape: (t: string) => void): Promise<string> {
  const info = await api.modeleDetourage(q);
  if (!info.present) etape(q === 'haute' ? t('Téléchargement du modèle haute qualité (224 Mo, une seule fois)…') : t('Téléchargement du modèle (5 Mo, une seule fois)…'));
  return api.preparerModeleDetourage(q);
}

function session(etape: (t: string) => void): Promise<InferenceSession> {
  sessionRapide ??= (async () => {
    const o = await chargerOrt();
    const adresse = await preparer('rapide', etape);
    etape(t('Chargement du modèle…'));
    const octets = new Uint8Array(await (await fetch(adresse)).arrayBuffer());
    const gpu = 'gpu' in navigator && !sansGpu;
    try {
      return await o.InferenceSession.create(octets, { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' });
    } catch {
      return await o.InferenceSession.create(octets, { executionProviders: ['wasm'] });
    }
  })();
  sessionRapide.catch(() => {
    sessionRapide = null;
  });
  return sessionRapide;
}

/** Petit modèle dans l'interface ; si la carte graphique refuse une opération, recommence sur le processeur. */
async function lancerRapide(etape: (t: string) => void, entree: Float32Array, n: number): Promise<{ donnees: Float32Array; dims: readonly number[] }> {
  const o = await chargerOrt();
  const essai = async () => {
    const s = await session(etape);
    const sortie = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', entree, [1, 3, n, n]) });
    const r = sortie[s.outputNames[0]];
    return { donnees: r.data as Float32Array, dims: r.dims };
  };
  try {
    return await essai();
  } catch (e) {
    if (sansGpu) throw e;
    sansGpu = true;
    sessionRapide = null;
    etape(t('L’IA retire le fond (processeur)…'));
    return essai();
  }
}

/**
 * Masque du sujet (0–255 par pixel, taille de la source). L'image n'est pas modifiée.
 */
export async function masqueSujet(source: HTMLCanvasElement, q: QualiteDetourage, etape: (t: string) => void = () => {}): Promise<Uint8ClampedArray> {
  const p = PARAMS[q];
  if (q === 'haute') await preparer('haute', etape);
  else await session(etape);
  etape(t('L’IA retire le fond…'));
  const n = p.taille;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; // zones transparentes vues comme un fond blanc
  ctx.fillRect(0, 0, n, n);
  ctx.drawImage(source, 0, 0, n, n);
  const px = ctx.getImageData(0, 0, n, n).data;
  const entree = new Float32Array(3 * n * n);
  for (let i = 0; i < n * n; i++) {
    for (let k = 0; k < 3; k++) entree[k * n * n + i] = (px[i * 4 + k] / 255 - p.moyenne[k]) / p.ecart[k];
  }
  const { donnees: v, dims } = q === 'haute' ? await api.detourerNatif(entree, n) : await lancerRapide(etape, entree, n);
  const mh = Number(dims[dims.length - 2]);
  const mw = Number(dims[dims.length - 1]);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < mw * mh; i++) {
    if (v[i] < min) min = v[i];
    if (v[i] > max) max = v[i];
  }
  const sigmoide = min < -0.01 || max > 1.01;
  const m = document.createElement('canvas');
  m.width = mw;
  m.height = mh;
  const mctx = m.getContext('2d')!;
  const im = mctx.createImageData(mw, mh);
  for (let i = 0; i < mw * mh; i++) {
    let a = sigmoide ? 1 / (1 + Math.exp(-v[i])) : v[i];
    if (p.minMax && !sigmoide && max > min) a = (v[i] - min) / (max - min);
    im.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
  }
  mctx.putImageData(im, 0, 0);
  // Masque remis à la taille de l'image (lissé par le navigateur)
  const r = document.createElement('canvas');
  r.width = source.width;
  r.height = source.height;
  const rctx = r.getContext('2d', { willReadFrequently: true })!;
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(m, 0, 0, r.width, r.height);
  const d = rctx.getImageData(0, 0, r.width, r.height).data;
  const masque = new Uint8ClampedArray(r.width * r.height);
  for (let i = 0; i < masque.length; i++) masque[i] = d[i * 4 + 3];
  return masque;
}

/** Retire le fond de `source` (modifiée sur place). */
export async function retirerFond(source: HTMLCanvasElement, q: QualiteDetourage, etape?: (t: string) => void): Promise<void> {
  const masque = await masqueSujet(source, q, etape);
  const ctx = source.getContext('2d', { willReadFrequently: true })!;
  const im = ctx.getImageData(0, 0, source.width, source.height);
  for (let i = 0; i < masque.length; i++) im.data[i * 4 + 3] = Math.round((im.data[i * 4 + 3] * masque[i]) / 255);
  ctx.putImageData(im, 0, 0);
}
