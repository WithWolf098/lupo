// Export de la carte du jeu : image PNG (dessinée sur un canvas) ou fichier .canvas (Obsidian / JSON Canvas).

export interface DonneesCarte {
  nom: string;
  cats: { cle: string; titre: string; couleur: string; x: number; y: number }[];
  systemes: { cle: string; cat: string; nom: string; description?: string; fichiers: string[]; couleur: string; nb: number; x: number; y: number }[];
  /** Traits catégorie → système (chemins SVG, repère de la carte). */
  fonds: { d: string; couleur: string; alpha: number; largeur: number }[];
  /** Liens entre systèmes (`require`) : courbe + pointe de flèche (« x,y x,y x,y »). */
  liens: { de: string; vers: string; d: string; fleche: string }[];
  bornes: { x1: number; y1: number; x2: number; y2: number };
}

const CENTRE = { l: 260, h: 78 };
const CAT = { l: 200, h: 56 };
const SYS = { l: 190, h: 34 };
const FOND = '#110f0d';
const PANNEAU = '#14120f';
const PANNEAU_2 = '#1b1814';
const TEXTE = '#ede6dc';
const ATTENUE = '#958c80';

// ---------- PNG ----------

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** `part`% de la couleur `a` sur la couleur `b` (comme color-mix du CSS). */
function melanger(a: string, part: number, b: string): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v * part + y[i] * (1 - part))).join(',')})`;
}

function rect(ctx: CanvasRenderingContext2D, cx: number, cy: number, l: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(cx - l / 2, cy - h / 2, l, h, r);
}

function ajuste(ctx: CanvasRenderingContext2D, texte: string, max: number): string {
  if (ctx.measureText(texte).width <= max) return texte;
  let t = texte;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

/** Dessine toute la carte (pas seulement la partie visible) et renvoie le PNG en base64. */
export function dessinerPng(d: DonneesCarte, avecLiens: boolean): string {
  const marge = 70;
  const b = d.bornes;
  const l = b.x2 - b.x1 + 2 * marge;
  const h = b.y2 - b.y1 + 2 * marge;
  const echelle = Math.min(2, 8000 / Math.max(l, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(l * echelle);
  canvas.height = Math.ceil(h * echelle);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = FOND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(echelle, 0, 0, echelle, (marge - b.x1) * echelle, (marge - b.y1) * echelle);
  const titres = "'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif";
  const police = "'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif";

  // Traits
  ctx.lineCap = 'round';
  for (const f of d.fonds) {
    ctx.globalAlpha = f.alpha;
    ctx.strokeStyle = f.couleur;
    ctx.lineWidth = f.largeur;
    ctx.stroke(new Path2D(f.d));
  }
  if (avecLiens) {
    ctx.strokeStyle = TEXTE;
    ctx.fillStyle = TEXTE;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.3;
    for (const lien of d.liens) {
      ctx.setLineDash([5, 5]);
      ctx.stroke(new Path2D(lien.d));
      ctx.setLineDash([]);
      const p = lien.fleche.split(' ').map((s) => s.split(',').map(Number));
      ctx.beginPath();
      p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // Centre
  rect(ctx, 0, 0, CENTRE.l, CENTRE.h, 18);
  ctx.fillStyle = PANNEAU_2;
  ctx.fill();
  ctx.strokeStyle = '#4cc97f66';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TEXTE;
  ctx.font = `700 22px ${titres}`;
  ctx.fillText(ajuste(ctx, d.nom, CENTRE.l - 36), 0, -10);
  ctx.fillStyle = ATTENUE;
  ctx.font = `11px Consolas, monospace`;
  ctx.fillText(`${d.systemes.length} SYSTÈME${d.systemes.length > 1 ? 'S' : ''} · ${d.cats.length} CATÉGORIE${d.cats.length > 1 ? 'S' : ''}`, 0, 18);

  // Catégories
  for (const c of d.cats) {
    rect(ctx, c.x, c.y, CAT.l, CAT.h, 16);
    ctx.fillStyle = melanger(c.couleur, 0.14, PANNEAU);
    ctx.fill();
    ctx.strokeStyle = melanger(c.couleur, 0.55, FOND);
    ctx.stroke();
    ctx.fillStyle = TEXTE;
    ctx.font = `700 14.5px ${titres}`;
    const nb = d.systemes.filter((s) => s.cat === c.cle).length;
    ctx.fillText(ajuste(ctx, c.titre, CAT.l - 64), c.x - 8, c.y);
    // pastille du nombre de systèmes
    const w = ctx.measureText(c.titre).width;
    const px = Math.min(c.x - 8 + w / 2, c.x + CAT.l / 2 - 40) + 20;
    rect(ctx, px, c.y, 24, 18, 9);
    ctx.fillStyle = melanger(c.couleur, 0.22, PANNEAU);
    ctx.fill();
    ctx.fillStyle = c.couleur;
    ctx.font = `700 10.5px ${police}`;
    ctx.fillText(String(nb), px, c.y + 0.5);
  }

  // Systèmes
  ctx.textAlign = 'left';
  for (const s of d.systemes) {
    rect(ctx, s.x, s.y, SYS.l, SYS.h, 17);
    ctx.fillStyle = PANNEAU_2;
    ctx.fill();
    ctx.strokeStyle = melanger(s.couleur, 0.4, '#2b2621');
    ctx.stroke();
    ctx.fillStyle = s.couleur;
    ctx.beginPath();
    ctx.arc(s.x - SYS.l / 2 + 14, s.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = TEXTE;
    ctx.font = `12.5px ${police}`;
    ctx.fillText(ajuste(ctx, s.nom, SYS.l - 34 - (s.nb > 1 ? 26 : 0)), s.x - SYS.l / 2 + 26, s.y + 0.5);
    if (s.nb > 1) {
      ctx.textAlign = 'center';
      ctx.fillStyle = s.couleur;
      ctx.font = `700 10.5px ${police}`;
      ctx.fillText(String(s.nb), s.x + SYS.l / 2 - 20, s.y + 0.5);
      ctx.textAlign = 'left';
    }
  }

  // Signature discrète
  ctx.setTransform(echelle, 0, 0, echelle, 0, 0);
  ctx.fillStyle = ATTENUE;
  ctx.globalAlpha = 0.7;
  ctx.font = `600 11px Consolas, monospace`;
  ctx.fillText(`CARTE DU JEU · ${d.nom}`, 18, 22);
  return canvas.toDataURL('image/png').split(',')[1];
}

// ---------- .canvas (JSON Canvas, ouvert par Obsidian) ----------

type Cote = 'top' | 'right' | 'bottom' | 'left';

/** Les systèmes sont plus grands sur le canvas (description + scripts) : on écarte tout d'autant. */
const ECHELLE_CANVAS = 2.3;

export function construireCanvas(d: DonneesCarte): string {
  const nodes: Record<string, unknown>[] = [];
  const edges: Record<string, unknown>[] = [];
  let n = 0;
  const id = () => (++n).toString(16).padStart(16, '0');
  const ids = new Map<string, { id: string; x: number; y: number }>();
  const poser = (cle: string, x: number, y: number, l: number, h: number, extra: Record<string, unknown>) => {
    const ident = id();
    const [cx, cy] = [Math.round(x * ECHELLE_CANVAS), Math.round(y * ECHELLE_CANVAS)];
    nodes.push({ id: ident, type: 'text', x: cx - l / 2, y: cy - h / 2, width: l, height: h, ...extra });
    ids.set(cle, { id: ident, x: cx, y: cy });
  };

  poser('@centre', 0, 0, 280, 80, { text: `# ${d.nom}\n${d.systemes.length} systèmes · ${d.cats.length} catégories`, color: '#4cc97f' });
  for (const c of d.cats) poser(`c:${c.cle}`, c.x, c.y, 220, 60, { text: `**${c.titre}**`, color: c.couleur });
  for (const s of d.systemes) {
    const lignes = [`**${s.nom}**`];
    if (s.description) lignes.push(s.description);
    if (s.fichiers.length) lignes.push(`\`${s.fichiers.slice(0, 2).join('`, `')}\`${s.fichiers.length > 2 ? ` +${s.fichiers.length - 2}` : ''}`);
    poser(`s:${s.cle}`, s.x, s.y, 250, 90, { text: lignes.join('\n\n'), color: s.couleur });
  }

  const cotes = (a: { x: number; y: number }, b: { x: number; y: number }): [Cote, Cote] => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    if (Math.abs(dx) * 0.6 > Math.abs(dy)) return dx > 0 ? ['right', 'left'] : ['left', 'right'];
    return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
  };
  const relier = (de: string, vers: string, extra: Record<string, unknown> = {}) => {
    const [a, b] = [ids.get(de), ids.get(vers)];
    if (!a || !b) return;
    const [fromSide, toSide] = cotes(a, b);
    edges.push({ id: id(), fromNode: a.id, fromSide, toNode: b.id, toSide, ...extra });
  };
  for (const c of d.cats) relier('@centre', `c:${c.cle}`, { color: c.couleur });
  for (const s of d.systemes) relier(`c:${s.cat}`, `s:${s.cle}`, { color: s.couleur });
  for (const l of d.liens) relier(`s:${l.de}`, `s:${l.vers}`, { toEnd: 'arrow', label: 'utilise' });

  return JSON.stringify({ nodes, edges }, null, '\t');
}
