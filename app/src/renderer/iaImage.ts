// Éditeur d'images : agrandir (Real-ESRGAN dans le main) et vectoriser (imagetracerjs) les pixels d'un calque d'image.
import { api } from './api';
import { canvasDe, ctx2d } from './moteurImage';

/** Les pixels transparents prennent la couleur de leurs voisins opaques (sinon l'agrandissement fait un liseré noir). */
function etalerCouleurs(d: Uint8ClampedArray, l: number, h: number): Uint8Array {
  const rgb = new Uint8Array(l * h * 3);
  const plein = new Uint8Array(l * h);
  for (let i = 0; i < l * h; i++) {
    rgb[i * 3] = d[i * 4];
    rgb[i * 3 + 1] = d[i * 4 + 1];
    rgb[i * 3 + 2] = d[i * 4 + 2];
    plein[i] = d[i * 4 + 3] > 8 ? 1 : 0;
  }
  for (let passe = 0; passe < 6; passe++) {
    const ajoutes: number[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < l; x++) {
        const i = y * l + x;
        if (plein[i]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (const j of [x > 0 ? i - 1 : -1, x < l - 1 ? i + 1 : -1, y > 0 ? i - l : -1, y < h - 1 ? i + l : -1]) {
          if (j < 0 || !plein[j]) continue;
          r += rgb[j * 3];
          g += rgb[j * 3 + 1];
          b += rgb[j * 3 + 2];
          n++;
        }
        if (!n) continue;
        rgb[i * 3] = r / n;
        rgb[i * 3 + 1] = g / n;
        rgb[i * 3 + 2] = b / n;
        ajoutes.push(i);
      }
    if (!ajoutes.length) break;
    for (const i of ajoutes) plein[i] = 1;
  }
  return rgb;
}

/** Agrandit ×2 ou ×4 avec Real-ESRGAN (couleurs) ; la transparence est agrandie en douceur. */
export async function agrandirCanvas(src: HTMLCanvasElement, facteur: 2 | 4): Promise<HTMLCanvasElement> {
  const l = src.width;
  const h = src.height;
  if (Math.max(l, h) > 1024) throw new Error('Image déjà grande (plus de 1024 px de côté) : pas besoin de l’agrandir.');
  const d = ctx2d(src).getImageData(0, 0, l, h).data;
  const sortie = await api.agrandirImage(etalerCouleurs(d, l, h), l, h);
  const L = l * 4;
  const H = h * 4;
  // transparence agrandie par le navigateur
  const alpha = canvasDe(L, H);
  const ca = ctx2d(alpha);
  ca.imageSmoothingQuality = 'high';
  ca.drawImage(src, 0, 0, L, H);
  const da = ca.getImageData(0, 0, L, H);
  const p = da.data;
  for (let i = 0, j = 0; i < p.length; i += 4, j += 3) {
    p[i] = sortie[j];
    p[i + 1] = sortie[j + 1];
    p[i + 2] = sortie[j + 2];
  }
  const grand = canvasDe(L, H);
  ctx2d(grand).putImageData(da, 0, 0);
  if (facteur === 4) return grand;
  const moitie = canvasDe(l * 2, h * 2);
  const cm = ctx2d(moitie);
  cm.imageSmoothingQuality = 'high';
  cm.drawImage(grand, 0, 0, l * 2, h * 2);
  return moitie;
}

interface Traceur {
  imagedataToSVG(imgd: ImageData, options: Record<string, unknown>): string;
}

/**
 * Vectorise (formes de couleur unie, bords lisses) puis redessine plus grand : un dessin net et « plat »,
 * qui s'agrandit sans pixels. `couleurs` = nombre de couleurs gardées, `detail` 0 (simplifié) → 1 (fidèle).
 */
export async function vectoriserCanvas(src: HTMLCanvasElement, couleurs: number, detail: number): Promise<{ canvas: HTMLCanvasElement; svg: string }> {
  const mod = (await import('imagetracerjs')) as unknown as { default?: Traceur } & Traceur;
  const traceur: Traceur = mod.default ?? mod;
  // Travail sur 512 px de côté : assez pour des courbes douces (une petite image est d'abord grossie), assez peu pour rester rapide.
  const e = 512 / Math.max(src.width, src.height);
  const l = Math.max(1, Math.round(src.width * e));
  const h = Math.max(1, Math.round(src.height * e));
  const petit = canvasDe(l, h);
  const cp = ctx2d(petit);
  cp.imageSmoothingQuality = 'high';
  cp.drawImage(src, 0, 0, l, h);
  const svg = traceur.imagedataToSVG(cp.getImageData(0, 0, l, h), {
    numberofcolors: Math.round(Math.min(64, Math.max(2, couleurs))),
    colorsampling: 2,
    colorquantcycles: 3,
    ltres: 2.5 - detail * 1.5,
    qtres: 2.5 - detail * 1.5,
    pathomit: Math.round(24 - detail * 18),
    blurradius: detail < 0.3 ? 3 : 1,
    strokewidth: 1.5,
    linefilter: detail < 0.5,
    roundcoords: 2,
    viewbox: true,
  });
  // Redessin net : 2048 px au plus de côté, jamais plus petit que l'original.
  const k = Math.max(src.width / l, Math.min(4, 2048 / Math.max(l, h)));
  const L = Math.round(l * k);
  const H = Math.round(h * k);
  const url = URL.createObjectURL(new Blob([svg.replace('<svg ', `<svg width="${L}" height="${H}" `)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const out = canvasDe(L, H);
    const co = ctx2d(out);
    // Dessous : l'image floutée, pour boucher les petits trous entre les formes (zones trop petites retirées).
    co.filter = `blur(${Math.max(2, L / 200)}px)`;
    co.drawImage(src, 0, 0, L, H);
    co.filter = 'none';
    co.drawImage(img, 0, 0, L, H);
    // La transparence reste celle de l'image (pas de halo flou autour).
    co.globalCompositeOperation = 'destination-in';
    co.imageSmoothingQuality = 'high';
    co.drawImage(src, 0, 0, L, H);
    co.globalCompositeOperation = 'source-over';
    return { canvas: out, svg };
  } finally {
    URL.revokeObjectURL(url);
  }
}
