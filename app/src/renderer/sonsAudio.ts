// Onglet Sons : écoute des sons Roblox dans Lupo, réglés comme en jeu (volume, vitesse, morceau gardé, variation).
// Les sons sont téléchargés par le process principal (clé Roblox, cache disque) puis décodés une fois (Web Audio).
import { useSyncExternalStore } from 'react';
import type { ActionSon, VarianteSon } from '../shared/api';
import { api } from './api';

let ctx: AudioContext | null = null;
const contexte = () => (ctx ??= new AudioContext());
const tampons = new Map<string, Promise<AudioBuffer>>();

/** Son décodé (téléchargé une seule fois). */
export function chargerSon(id: string): Promise<AudioBuffer> {
  let p = tampons.get(id);
  if (!p) {
    p = api.sonRoblox(id).then((o) => contexte().decodeAudioData(o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength) as ArrayBuffer));
    p.catch(() => tampons.delete(id));
    tampons.set(id, p);
  }
  return p;
}

/** Lecture en cours (la dernière lancée), pour la tête de lecture et le bouton ▶ / ■. */
export interface Lecture {
  cle: string;
  /** Temps du contexte au départ, morceau joué (secondes du son d'origine), vitesse réelle. */
  t0: number;
  debut: number;
  fin: number;
  vitesse: number;
}

let lecture: Lecture | null = null;
const sources = new Set<AudioBufferSourceNode>();
const ecouteurs = new Set<() => void>();
const notifier = () => ecouteurs.forEach((f) => f());

export function useLecture(): Lecture | null {
  return useSyncExternalStore(
    (f) => {
      ecouteurs.add(f);
      return () => ecouteurs.delete(f);
    },
    () => lecture,
  );
}

/** Position actuelle (secondes du son d'origine) de la lecture `cle`, ou null. */
export function position(cle: string): number | null {
  if (!lecture || lecture.cle !== cle || !ctx) return null;
  return Math.min(lecture.fin, lecture.debut + (ctx.currentTime - lecture.t0) * lecture.vitesse);
}

export function arreter(): void {
  for (const s of sources) {
    try {
      s.stop();
    } catch {
      /* déjà fini */
    }
  }
  sources.clear();
  if (lecture) {
    lecture = null;
    notifier();
  }
}

/**
 * Joue un son avec ses réglages. `variation` : hauteur changée au hasard (comme en jeu).
 * `superposer` : ne coupe pas les sons déjà lancés (bouton « Écouter » cliqué plusieurs fois, comme dans le jeu).
 * `depart` : secondes du son d'origine où commencer (clic sur l'onde), ramenées dans le morceau gardé.
 */
export async function jouerVariante(v: VarianteSon, cle: string, options: { variation?: number; superposer?: boolean; depart?: number } = {}): Promise<void> {
  if (!options.superposer) arreter();
  const tampon = await chargerSon(v.id);
  const c = contexte();
  if (c.state === 'suspended') await c.resume();
  const src = c.createBufferSource();
  src.buffer = tampon;
  const variation = options.variation ?? 0;
  const vitesse = Math.max(0.05, v.vitesse * (1 + (Math.random() * 2 - 1) * variation));
  src.playbackRate.value = vitesse;
  const gain = c.createGain();
  // Sound.Volume de Roblox ≈ gain linéaire (0,5 = moitié).
  gain.gain.value = Math.min(10, Math.max(0, v.volume));
  src.connect(gain).connect(c.destination);
  const morceau = Math.min(Math.max(0, v.debut ?? 0), tampon.duration);
  const fin = v.fin && v.fin > morceau ? Math.min(v.fin, tampon.duration) : tampon.duration;
  const debut = options.depart === undefined ? morceau : Math.min(Math.max(options.depart, morceau), Math.max(morceau, fin - 0.05));
  src.start(0, debut, Math.max(0.01, fin - debut));
  sources.add(src);
  lecture = { cle, t0: c.currentTime, debut, fin, vitesse };
  notifier();
  src.onended = () => {
    sources.delete(src);
    if (lecture?.cle === cle && sources.size === 0) {
      lecture = null;
      notifier();
    }
  };
}

/** Tire un son de l'action selon les chances (comme le module du jeu). */
export function tirer(a: ActionSon): number {
  const poids = a.sons.map((s) => Math.max(0, s.chance ?? 1));
  const total = poids.reduce((x, y) => x + y, 0);
  if (total <= 0) return 0;
  let r = Math.random() * total;
  for (let i = 0; i < poids.length; i++) {
    r -= poids[i];
    if (r <= 0) return i;
  }
  return poids.length - 1;
}

/** Joue l'action comme en jeu : un son tiré au hasard + variation. Renvoie l'index joué. */
export function jouerAction(nom: string, a: ActionSon): Promise<number> {
  if (!a.sons.length) return Promise.resolve(-1);
  const i = tirer(a);
  return jouerVariante(a.sons[i], `${nom}#${i}`, { variation: a.variation, superposer: true }).then(() => i);
}

/** Pics de l'onde (0 à 1) en `n` colonnes, pour le dessin. */
const picsCache = new WeakMap<AudioBuffer, Map<number, Float32Array>>();
export function pics(tampon: AudioBuffer, n: number): Float32Array {
  let m = picsCache.get(tampon);
  if (!m) picsCache.set(tampon, (m = new Map()));
  const deja = m.get(n);
  if (deja) return deja;
  const r = new Float32Array(n);
  const canaux = Array.from({ length: tampon.numberOfChannels }, (_, i) => tampon.getChannelData(i));
  const pas = tampon.length / n;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * pas);
    const b = Math.min(tampon.length, Math.floor((i + 1) * pas));
    let p = 0;
    for (const d of canaux) for (let j = a; j < b; j += 4) p = Math.max(p, Math.abs(d[j]));
    r[i] = p;
    max = Math.max(max, p);
  }
  if (max > 0) for (let i = 0; i < n; i++) r[i] /= max;
  m.set(n, r);
  return r;
}

// ---------- Découpeur ----------

/** Décode les octets d'un fichier son (mp3, ogg, wav…). */
export function decoder(octets: Uint8Array): Promise<AudioBuffer> {
  return contexte().decodeAudioData(octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength) as ArrayBuffer);
}

export interface ReglagesMorceau {
  debut: number;
  fin: number;
  /** Fondus en secondes. */
  fonduEntree: number;
  fonduSortie: number;
  /** Gain linéaire (1 = tel quel). */
  gain: number;
}

/** Courbe de volume du morceau (fondus + gain), appliquée à partir de `t0` (temps du contexte). */
function appliquerEnveloppe(g: GainNode, m: ReglagesMorceau, t0: number, depart = m.debut) {
  const duree = m.fin - m.debut;
  const fe = Math.min(m.fonduEntree, duree / 2);
  const fs = Math.min(m.fonduSortie, duree / 2);
  const p = g.gain;
  const at = (x: number) => t0 + (x - depart); // x = temps dans le son d'origine
  const valeur = (x: number) => {
    let v = m.gain;
    if (fe > 0 && x < m.debut + fe) v *= Math.max(0, (x - m.debut) / fe);
    if (fs > 0 && x > m.fin - fs) v *= Math.max(0, (m.fin - x) / fs);
    return v;
  };
  p.cancelScheduledValues(0);
  p.setValueAtTime(valeur(depart), t0);
  if (fe > 0 && depart < m.debut + fe) p.linearRampToValueAtTime(m.gain, at(m.debut + fe));
  if (fs > 0) {
    if (depart < m.fin - fs) p.setValueAtTime(m.gain, at(m.fin - fs));
    p.linearRampToValueAtTime(0, at(m.fin));
  }
}

let boucle = false;
export const reglerBoucle = (b: boolean) => (boucle = b);

/** Joue un morceau d'un son décodé (depuis `depart`), avec fondus et gain ; rejoue en boucle si `reglerBoucle(true)`. */
export async function jouerMorceau(tampon: AudioBuffer, cle: string, m: ReglagesMorceau, depart = m.debut): Promise<void> {
  arreter();
  const c = contexte();
  if (c.state === 'suspended') await c.resume();
  const lancer = (de: number) => {
    const src = c.createBufferSource();
    src.buffer = tampon;
    const g = c.createGain();
    src.connect(g).connect(c.destination);
    const t0 = c.currentTime + 0.01;
    appliquerEnveloppe(g, m, t0, de);
    src.start(t0, de, Math.max(0.01, m.fin - de));
    sources.add(src);
    lecture = { cle, t0, debut: de, fin: m.fin, vitesse: 1 };
    notifier();
    src.onended = () => {
      sources.delete(src);
      if (lecture?.cle !== cle || sources.size) return;
      if (boucle) lancer(m.debut);
      else {
        lecture = null;
        notifier();
      }
    };
  };
  lancer(Math.min(Math.max(depart, m.debut), m.fin - 0.01));
}

/** Plus forte valeur (0 à 1) dans la zone. */
export function crete(tampon: AudioBuffer, debut: number, fin: number): number {
  const a = Math.max(0, Math.floor(debut * tampon.sampleRate));
  const b = Math.min(tampon.length, Math.ceil(fin * tampon.sampleRate));
  let p = 0;
  for (let k = 0; k < tampon.numberOfChannels; k++) {
    const d = tampon.getChannelData(k);
    for (let i = a; i < b; i++) {
      const v = Math.abs(d[i]);
      if (v > p) p = v;
    }
  }
  return p;
}

/** Min / max par colonne entre deux instants (onde zoomée). */
export function colonnes(tampon: AudioBuffer, debut: number, fin: number, n: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(n);
  const max = new Float32Array(n);
  const d = tampon.getChannelData(0);
  const d2 = tampon.numberOfChannels > 1 ? tampon.getChannelData(1) : null;
  const sr = tampon.sampleRate;
  for (let i = 0; i < n; i++) {
    const a = Math.floor((debut + ((fin - debut) * i) / n) * sr);
    const b = Math.max(a + 1, Math.floor((debut + ((fin - debut) * (i + 1)) / n) * sr));
    let lo = 0;
    let hi = 0;
    const pas = Math.max(1, Math.floor((b - a) / 2000));
    for (let j = Math.max(0, a); j < Math.min(tampon.length, b); j += pas) {
      const v = d2 ? (d[j] + d2[j]) / 2 : d[j];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[i] = lo;
    max[i] = hi;
  }
  return { min, max };
}

/** Fabrique le morceau (fondus + gain) en WAV 16 bits. */
export async function morceauEnWav(tampon: AudioBuffer, m: ReglagesMorceau): Promise<Uint8Array> {
  const duree = Math.max(0.01, m.fin - m.debut);
  const sr = tampon.sampleRate;
  const canaux = Math.min(2, tampon.numberOfChannels);
  const hors = new OfflineAudioContext(canaux, Math.ceil(duree * sr), sr);
  const src = hors.createBufferSource();
  src.buffer = tampon;
  const g = hors.createGain();
  src.connect(g).connect(hors.destination);
  appliquerEnveloppe(g, m, 0);
  src.start(0, m.debut, duree);
  const r = await hors.startRendering();
  // WAV PCM 16 bits
  const n = r.length;
  const octets = new ArrayBuffer(44 + n * canaux * 2);
  const v = new DataView(octets);
  const ecrire = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  ecrire(0, 'RIFF');
  v.setUint32(4, 36 + n * canaux * 2, true);
  ecrire(8, 'WAVE');
  ecrire(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, canaux, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * canaux * 2, true);
  v.setUint16(32, canaux * 2, true);
  v.setUint16(34, 16, true);
  ecrire(36, 'data');
  v.setUint32(40, n * canaux * 2, true);
  const donnees = Array.from({ length: canaux }, (_, k) => r.getChannelData(k));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < canaux; k++) {
      const x = Math.max(-1, Math.min(1, donnees[k][i]));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
  return new Uint8Array(octets);
}
