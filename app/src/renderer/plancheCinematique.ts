/**
 * Outil voir_cinematique des agents : images prises par la caméra du film (16:9, bandes et fondus compris) à plusieurs
 * instants, plus une vue de dessus du trajet de la caméra (points numérotés = images de la planche).
 */
import * as THREE from 'three';
import type { DemandeRenduApercu, ResultatPlancheAnimation } from '../shared/api';
import { SceneCinematique, ambianceCine, cameraA, fondu, lireCinematique, plans, tempsScene } from './cinematiqueRoblox';
import { eclairer } from './mannequin';

const L = 400;
const H = 225;

export async function rendrePlancheCinematique(d: DemandeRenduApercu): Promise<ResultatPlancheAnimation> {
  const res = lireCinematique(d.texte);
  if ('erreur' in res) return { texte: `Cinématique illisible : ${res.erreur}`, erreur: true };
  const c = res.cine;
  const sc = new SceneCinematique(c);
  await sc.charger(d.projet, async (f) => {
    try {
      const x = await window.api.lireFichier(f);
      return 'binaire' in x ? null : x.texte;
    } catch {
      return null;
    }
  });
  if (c.personnages?.some((q) => q.modele)) await sc.chargerModeles(async (f, scene) => (await window.api.apercu3D({ chemin: f }, scene)).glb);
  const nbImages =Math.min(12, Math.max(2, Math.round(Number(d.options.images) || 8)));
  const demandes = Array.isArray(d.options.temps)
    ? (d.options.temps as unknown[])
        .map(Number)
        .filter((x) => Number.isFinite(x))
        .slice(0, 12)
    : [];
  const temps: number[] = demandes.length ? demandes : Array.from({ length: nbImages }, (_, i) => Math.round(((c.duree * (i + 0.5)) / nbImages) * 100) / 100);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(L, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  ambianceCine(scene, eclairer(scene, renderer), sc);
  scene.add(sc.groupe);
  sc.camera.aspect = L / H;

  const n = temps.length + 1; // + la vue de dessus
  const cols = n <= 4 ? n : n <= 9 ? 3 : 4;
  const lignes = Math.ceil(n / cols);
  const planche = document.createElement('canvas');
  planche.width = cols * L + (cols + 1) * 6;
  planche.height = lignes * (H + 22) + 6;
  const p = planche.getContext('2d')!;
  p.fillStyle = '#1b1814';
  p.fillRect(0, 0, planche.width, planche.height);
  const lesPlans = plans(c);
  const case_ = (i: number) => ({ x: 6 + (i % cols) * (L + 6), y: 6 + Math.floor(i / cols) * (H + 22) });

  // Gênes de la caméra vérifiées sur tout le film (toutes les 0,1 s), pas seulement sur les images de la planche.
  const genes = new Map<string, number[]>();
  for (let f = 0; f <= c.duree + 1e-6; f += 0.1) {
    sc.poser(f);
    for (const g of sc.genes()) genes.set(g, [...(genes.get(g) ?? []), Math.round(f * 10) / 10]);
  }

  temps.forEach((t, i) => {
    sc.poser(t);
    renderer.render(scene, sc.camera);
    const { x, y } = case_(i);
    p.drawImage(renderer.domElement, x, y + 18);
    if (c.bandes) {
      p.fillStyle = '#000';
      p.fillRect(x, y + 18, L, H * 0.1);
      p.fillRect(x, y + 18 + H * 0.9, L, H * 0.1);
    }
    const v = fondu(c, t);
    if (v.force > 0) {
      p.globalAlpha = v.force;
      p.fillStyle = v.couleur;
      p.fillRect(x, y + 18, L, H);
      p.globalAlpha = 1;
    }
    const plan = [...lesPlans].reverse().find((q) => q.t <= t + 1e-6);
    p.fillStyle = '#ede6dc';
    p.font = '600 13px "Segoe UI", sans-serif';
    const s = tempsScene(c, t);
    p.fillText(
      `${i + 1} · ${t.toFixed(2).replace('.', ',')} s${Math.abs(s - t) > 0.01 ? ` (scène ${s.toFixed(2).replace('.', ',')})` : ''} · ${plan?.nom ?? ''}`,
      x + 2,
      y + 13,
    );
  });

  // Vue de dessus : trajet de la caméra (orange), positions des images (numéros), décor et personnages.
  const b = sc.boite();
  const centre = b.getCenter(new THREE.Vector3());
  const taille = b.getSize(new THREE.Vector3());
  const demi = Math.max(taille.x / 2 / (L / H), taille.z / 2) * 1.15;
  const ortho = new THREE.OrthographicCamera(-demi * (L / H), demi * (L / H), demi, -demi, 0.1, 5000);
  ortho.position.set(centre.x, b.max.y + 100, centre.z);
  ortho.up.set(0, 0, -1);
  ortho.lookAt(centre.x, 0, centre.z);
  const trajet = new THREE.Line(new THREE.BufferGeometry().setFromPoints(sc.trajetCamera()), new THREE.LineBasicMaterial({ color: 0xeb9a45 }));
  scene.add(trajet);
  sc.poser(temps[0]);
  renderer.render(scene, ortho);
  const { x, y } = case_(temps.length);
  p.drawImage(renderer.domElement, x, y + 18);
  p.fillStyle = '#ede6dc';
  p.fillText('Vue de dessus (haut = -Z) · trajet de la caméra en orange', x + 2, y + 13);
  const versCase = (v: THREE.Vector3) => {
    const q = v.clone().project(ortho);
    return { cx: x + ((q.x + 1) / 2) * L, cy: y + 18 + ((1 - q.y) / 2) * H };
  };
  p.font = '700 11px "Segoe UI", sans-serif';
  temps.forEach((t, i) => {
    const { cx, cy } = versCase(cameraA(c, t).pos);
    p.fillStyle = '#eb9a45';
    p.beginPath();
    p.arc(cx, cy, 7, 0, Math.PI * 2);
    p.fill();
    p.fillStyle = '#1b1814';
    p.fillText(String(i + 1), cx - (i + 1 >= 10 ? 6 : 3), cy + 4);
  });
  scene.remove(trajet);
  trajet.geometry.dispose();
  sc.liberer();
  renderer.dispose();

  const l: string[] = [
    `Cinématique « ${c.nom ?? 'sans nom'} » : ${c.duree} s de film, ${lesPlans.length} plan(s) : ${lesPlans.map((q) => `${q.nom} à ${q.t} s`).join(', ')}.`,
  ];
  if (c.ralentis?.length) l.push(`Ralentis : ${c.ralentis.map((r) => `${r.debut}–${r.fin} s ×${r.vitesse}`).join(', ')}.`);
  if (c.arrets?.length) l.push(`Arrêts sur image : ${c.arrets.map((a) => `${a.t} s (${a.duree} s)`).join(', ')}.`);
  if (c.personnages?.length) l.push(`Acteurs : ${sc.tailles().join(' ; ')}.`);
  if (c.effets?.length) l.push(`Effets : ${c.effets.map((e) => `${e.fichier} à ${e.t} s`).join(', ')}.`);
  for (const a of [...res.avertissements, ...sc.avertissements]) l.push(`⚠ ${a}`);
  for (const [g, ts] of genes) l.push(`⚠ De ${String(ts[0]).replace('.', ',')} à ${String(ts[ts.length - 1]).replace('.', ',')} s : ${g}.`);
  l.push('Décor en formes simples (blocs, boules, cylindres) : la vraie map n’est pas dessinée. Sol = Baseplate en cases de 4 studs.');
  return { texte: l.join('\n'), image: planche.toDataURL('image/jpeg', 0.86).split(',')[1] };
}
