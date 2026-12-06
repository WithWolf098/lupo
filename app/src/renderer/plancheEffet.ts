/**
 * Outil voir_effet des agents : l'effet est simulé (même code que l'aperçu, même hasard) et photographié à plusieurs
 * instants par une caméra fixe cadrée sur toute son étendue.
 */
import * as THREE from 'three';
import type { DemandeRenduApercu, ResultatPlancheAnimation } from '../shared/api';
import { type FondEffet, SceneEffet, cadrerCamera, chargerTextures, fondEffet, lireEffet, texturesDe } from './effetRoblox';
import { eclairer } from './mannequin';

const L = 360;
const H = 300;

export async function rendrePlancheEffet(d: DemandeRenduApercu): Promise<ResultatPlancheAnimation> {
  const res = lireEffet(d.texte, d.fichier);
  if ('erreur' in res) return { texte: `Effet illisible : ${res.erreur}`, erreur: true };
  const textures = new Map<string, THREE.Texture | null>();
  await chargerTextures(texturesDe(res.racine), d.projet, textures);
  const effet = new SceneEffet(res.racine, textures);
  const n = Math.min(12, Math.max(2, Math.round(Number(d.options.images) || 6)));
  const duree = Math.min(20, Math.max(0.2, Number(d.options.duree) || Math.max(2, effet.cycle)));
  const boite = effet.etendue(duree);
  const taille = boite.getSize(new THREE.Vector3());

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(L, H, false);
  const scene = new THREE.Scene();
  eclairer(scene, renderer);
  // Ciel de Studio par défaut : l'agent juge l'effet sur le fond que verra le joueur.
  const fond: FondEffet = (['ciel', 'sombre', 'gris', 'clair'] as const).find((f) => f === d.options.fond) ?? 'ciel';
  scene.background = fondEffet(fond);
  // Grille d'1 stud : sur un fond clair, gris-bleu comme le sol de Studio (foncée, ses lignes serrées font un sol
  // sombre qui cache une fumée noire, comme le fond sombre).
  const clair = fond === 'ciel' || fond === 'clair';
  const cote = Math.max(8, Math.ceil(Math.max(taille.x, taille.z) * 1.6));
  scene.add(new THREE.GridHelper(cote, cote, clair ? 0x8e99a6 : 0x4a4239, clair ? 0xaab4bf : 0x2b2621));
  scene.add(effet.groupe);
  const camera = new THREE.PerspectiveCamera(45, L / H, 0.05, 1000);
  cadrerCamera(camera, boite);

  const cols = n <= 4 ? n : n <= 6 ? 3 : 4;
  const lignes = Math.ceil(n / cols);
  const planche = document.createElement('canvas');
  planche.width = cols * L + (cols + 1) * 6;
  planche.height = lignes * (H + 22) + 6;
  const p = planche.getContext('2d')!;
  p.fillStyle = '#1b1814';
  p.fillRect(0, 0, planche.width, planche.height);
  const instants = Array.from({ length: n }, (_, i) => (duree * (i + 1)) / n);
  const vivantes: number[] = [];
  effet.reinitialiser();
  for (let i = 0; i < n; i++) {
    effet.avancer(instants[i] - effet.temps);
    effet.dessiner(camera);
    renderer.render(scene, camera);
    const x = 6 + (i % cols) * (L + 6);
    const y = 6 + Math.floor(i / cols) * (H + 22);
    p.drawImage(renderer.domElement, x, y + 18);
    p.fillStyle = '#ede6dc';
    p.font = '600 13px "Segoe UI", sans-serif';
    const nb = effet.emetteurs.reduce((s, e) => s + e.particules.length, 0);
    vivantes.push(nb);
    p.fillText(`${i + 1} · ${instants[i].toFixed(2).replace('.', ',')} s · ${nb} particules`, x + 2, y + 13);
  }
  const st = effet.stats();
  effet.liberer();
  renderer.dispose();

  const lignesTexte = [
    `Effet « ${res.racine.nom} » simulé par Lupo sur ${duree.toFixed(1).replace('.', ',')} s (rendu approché ; grille = 1 stud ; halo lumineux non dessiné ici).`,
    `Étendue : ${taille.x.toFixed(1)} × ${taille.y.toFixed(1)} × ${taille.z.toFixed(1)} studs (un personnage fait ~5 studs de haut).`,
  ];
  for (const e of st.emetteurs)
    lignesTexte.push(
      `- ${e.classe} « ${e.nom} » : jusqu'à ${e.max} particules en même temps${!e.actif ? ' (Enabled = false' + (e.emission ? `, EmitCount ${e.emission})` : ')') : ''}.`,
    );
  if (st.rayons) lignesTexte.push(`- ${st.rayons} Beam`);
  if (st.trainees) lignesTexte.push(`- ${st.trainees} Trail (l'effet balaie en arc pour les montrer)`);
  if (st.lumieres) lignesTexte.push(`- ${st.lumieres} lumière(s)`);
  for (const a of st.avertissements) lignesTexte.push(`⚠ ${a}`);
  if (vivantes.every((x) => x === 0) && !st.rayons && !st.trainees) lignesTexte.push('⚠ Aucune particule visible sur la planche.');
  return { texte: lignesTexte.join('\n'), image: planche.toDataURL('image/jpeg', 0.86).split(',')[1] };
}
