/**
 * Décodage des textures `.dds` de Roblox Studio (DXT1, DXT3, DXT5 : celles de content/textures/particles),
 * première image seulement (pas les mipmaps). Renvoie un canvas utilisable comme image ou texture three.js.
 */

function couleur565(c: number): [number, number, number] {
  return [((c >> 11) & 31) * (255 / 31), ((c >> 5) & 63) * (255 / 63), (c & 31) * (255 / 31)];
}

/** Bloc de couleur DXT (8 octets) → 16 pixels RGBA. `quatre` : toujours 4 couleurs (DXT3 / DXT5). */
function blocCouleur(v: DataView, o: number, sortie: Uint8ClampedArray, l: number, x: number, y: number, quatre: boolean, alpha?: number[]): void {
  const c0 = v.getUint16(o, true);
  const c1 = v.getUint16(o + 2, true);
  const a = couleur565(c0);
  const b = couleur565(c1);
  const pal: [number, number, number, number][] = [
    [...a, 255],
    [...b, 255],
  ];
  if (c0 > c1 || quatre) {
    pal.push(
      [(2 * a[0] + b[0]) / 3, (2 * a[1] + b[1]) / 3, (2 * a[2] + b[2]) / 3, 255],
      [(a[0] + 2 * b[0]) / 3, (a[1] + 2 * b[1]) / 3, (a[2] + 2 * b[2]) / 3, 255],
    );
  } else pal.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 255], [0, 0, 0, 0]);
  const idx = v.getUint32(o + 4, true);
  for (let i = 0; i < 16; i++) {
    const px = x + (i & 3);
    const py = y + (i >> 2);
    if (px >= l) continue;
    const p = pal[(idx >> (2 * i)) & 3];
    const d = (py * l + px) * 4;
    if (d + 3 >= sortie.length) continue;
    sortie[d] = p[0];
    sortie[d + 1] = p[1];
    sortie[d + 2] = p[2];
    sortie[d + 3] = alpha ? alpha[i] : p[3];
  }
}

export function decoderDds(octets: Uint8Array): HTMLCanvasElement {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  if (v.getUint32(0, true) !== 0x20534444) throw new Error('Pas un fichier DDS.');
  const h = v.getUint32(12, true);
  const l = v.getUint32(16, true);
  const fourcc = String.fromCharCode(octets[84], octets[85], octets[86], octets[87]);
  if (!['DXT1', 'DXT3', 'DXT5'].includes(fourcc)) throw new Error(`Format DDS ${fourcc} pas pris en charge.`);
  const pixels = new Uint8ClampedArray(l * h * 4);
  const taille = fourcc === 'DXT1' ? 8 : 16;
  let o = 128;
  for (let by = 0; by < h; by += 4)
    for (let bx = 0; bx < l; bx += 4) {
      if (o + taille > octets.length) break;
      if (fourcc === 'DXT1') blocCouleur(v, o, pixels, l, bx, by, false);
      else if (fourcc === 'DXT3') {
        const alpha: number[] = [];
        for (let i = 0; i < 8; i++) {
          const b = octets[o + i];
          alpha.push((b & 15) * 17, (b >> 4) * 17);
        }
        blocCouleur(v, o + 8, pixels, l, bx, by, true, alpha);
      } else {
        const a0 = octets[o];
        const a1 = octets[o + 1];
        const pal = [a0, a1];
        if (a0 > a1) for (let i = 1; i <= 6; i++) pal.push(((7 - i) * a0 + i * a1) / 7);
        else {
          for (let i = 1; i <= 4; i++) pal.push(((5 - i) * a0 + i * a1) / 5);
          pal.push(0, 255);
        }
        // 16 indices de 3 bits sur 6 octets.
        let bits = 0n;
        for (let i = 5; i >= 0; i--) bits = (bits << 8n) | BigInt(octets[o + 2 + i]);
        const alpha: number[] = [];
        for (let i = 0; i < 16; i++) alpha.push(pal[Number((bits >> BigInt(3 * i)) & 7n)]);
        blocCouleur(v, o + 8, pixels, l, bx, by, true, alpha);
      }
      o += taille;
    }
  const cv = document.createElement('canvas');
  cv.width = l;
  cv.height = h;
  cv.getContext('2d')!.putImageData(new ImageData(pixels, l, h), 0, 0);
  return cv;
}
