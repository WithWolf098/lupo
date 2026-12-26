import { motsDuTitre, type JeuDetail } from './radar';
import type { RadarDistant } from './radarClient';
import type { LigneRadar } from '../shared/api';

/**
 * Outil `marche_roblox` des agents : le marché Roblox vu par le radar de Lupo (recherche, fiche d'un jeu, tendances, noms).
 * Réponses en texte court pour l'agent (skill analyser-idee). Sans Electron : testable avec Node.
 */

const JOUR = 86_400_000;
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nombre = (n: number) => nf.format(Math.round(n));
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d).replace('.', ',')} %`;
const signe = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x)} %`;
const age = (cree: number) => {
  if (!cree) return '?';
  const j = Math.floor((Date.now() - cree) / JOUR);
  return j < 60 ? `${j} j` : j < 730 ? `${Math.round(j / 30.4)} mois` : `${Math.round(j / 365)} ans`;
};
const depuis = (t: number) => (t ? `il y a ${age(t)}` : '?');
/** « ×1,5 » */
const fois = (x: number) => `×${x.toFixed(1).replace('.', ',')}`;
/** Titre sans [étiquettes], emojis ni ponctuation : « [⚖️] Grow a Garden 🌶️ » = « grow a garden ». */
const titrePropre = (s: string) =>
  s
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export interface DemandeMarche {
  action: 'chercher' | 'jeu' | 'tendances' | 'noms';
  texte?: string;
  pages?: number;
  jeu?: string;
  noms?: string[];
  nombre?: number;
}

/** Indicateurs du radar d'un jeu, en une ligne (vide si le radar ne le relève pas encore). */
function indicateurs(l: LigneRadar | undefined): string {
  if (!l || !l.joursValides) return l?.elan != null ? `élan ${fois(l.elan)}` : '';
  const p: string[] = [];
  if (l.croissance !== null) p.push(`7 j ${signe(l.croissance)}`);
  if (l.elan !== null) p.push(`élan ${fois(l.elan)}`);
  if (l.joursHausse >= 2) p.push(`${l.joursHausse} j de hausse`);
  if (l.percer !== null) p.push(`va percer ~${Math.round(l.percer)} %`);
  if (l.bots >= 30) p.push(`bots ? ${Math.round(l.bots)} %`);
  return p.join(' · ');
}

async function historique(radar: RadarDistant): Promise<string> {
  const r = await radar.resume();
  const j = r.premierReleve ? Math.floor((Date.now() - r.premierReleve) / JOUR) : 0;
  return `Radar de Lupo : ${nombre(r.jeuxSuivis)} jeux suivis, historique de ${j} jour(s) (relevés toutes les 30 min par le serveur Lupo, même quand Lupo est fermé ; la croissance sur 7 jours demande ~4 jours de relevés).`;
}

async function chercher(radar: RadarDistant, texte: string, pages: number, n: number): Promise<string> {
  const trouves = await radar.chercher(texte, pages);
  if (!trouves.length) return `Recherche Roblox « ${texte} » : aucun jeu trouvé.`;
  trouves.sort((a, b) => b.joueurs - a.joueurs);
  const total = trouves.reduce((s, g) => s + g.joueurs, 0);
  const tete = trouves.slice(0, n);
  const connus = new Map((await radar.lignes(tete.map((g) => g.id))).map((l) => [l.id, l]));
  // Âge et créateur des jeux inconnus du radar : demandés à Roblox (un seul appel pour 50 jeux).
  const inconnus = tete.filter((g) => !connus.get(g.id)?.cree).map((g) => g.id);
  const direct = new Map<number, JeuDetail>();
  if (inconnus.length) for (const d of await radar.detailsEnDirect(inconnus).catch(() => [])) direct.set(d.id, d);
  const part = (x: number) => (total ? x / total : 0);
  const top3 = tete.slice(0, 3).reduce((s, g) => s + g.joueurs, 0);
  const actifs = trouves.filter((g) => g.joueurs >= 100).length;
  const lignes = tete.map((g, i) => {
    const l = connus.get(g.id);
    const d = direct.get(g.id);
    const cree = l?.cree || (d?.created ? Date.parse(d.created) : 0);
    const createur = l?.createur || d?.creator?.name || '?';
    const votes = g.haut + g.bas;
    const likes = votes ? `${Math.round((100 * g.haut) / votes)} % J'aime` : 'pas de votes';
    const ind = indicateurs(l);
    return `${i + 1}. ${g.nom} — ${nombre(g.joueurs)} joueurs (${pct(part(g.joueurs))}) · ${likes} · ${age(cree)} · par ${createur}${ind ? ` · ${ind}` : ''} · id ${g.id}`;
  });
  const n1 = trouves[0];
  const lecture =
    part(n1.joueurs) > 0.8
      ? 'Le n°1 garde plus de 80 % des joueurs : marché verrouillé par l’original (une copie n’a presque aucune chance).'
      : part(n1.joueurs) > 0.5
        ? 'Le n°1 domine (plus de la moitié des joueurs) : il faut une vraie différence pour exister.'
        : 'Pas de jeu dominant : marché ouvert (vérifier qu’il y a assez de joueurs au total).';
  return [
    `Recherche Roblox « ${texte} » : ${trouves.length} jeux, ${nombre(total)} joueurs en ligne en ce moment.`,
    `Concentration : n°1 = ${pct(part(n1.joueurs))} (${n1.nom}), 3 premiers = ${pct(part(top3))}. Jeux à 100 joueurs ou plus : ${actifs}.`,
    lecture,
    '',
    ...lignes,
    trouves.length > n ? `… et ${trouves.length - n} autres (${nombre(trouves.slice(n).reduce((s, g) => s + g.joueurs, 0))} joueurs au total).` : '',
    '',
    await historique(radar),
  ]
    .filter((x, i, t) => x !== '' || t[i - 1] !== '')
    .join('\n');
}

/** id du jeu (universe) depuis un id, un id de place ou un lien roblox.com/games/<place>. */
async function trouverJeu(radar: RadarDistant, entree: string): Promise<number | null> {
  const lien = entree.match(/roblox\.com\/games\/(\d+)/i);
  if (lien) return (await radar.jeuDeLaPlace(Number(lien[1]))) ?? (await radar.jeuDeLaPlaceEnDirect(Number(lien[1])));
  const n = Number(entree.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  if ((await radar.lignes([n])).length) return n;
  const parPlace = await radar.jeuDeLaPlace(n);
  if (parPlace) return parPlace;
  const direct = await radar.detailsEnDirect([n]).catch(() => []);
  if (direct.length) return n;
  return radar.jeuDeLaPlaceEnDirect(n).catch(() => null);
}

async function ficheJeu(radar: RadarDistant, entree: string): Promise<string> {
  const id = await trouverJeu(radar, entree);
  if (!id) return `Jeu introuvable : « ${entree} » (donne l’id du jeu, l’id de la place ou le lien roblox.com/games/…).`;
  const [d] = await radar.detailsEnDirect([id]).catch(() => [] as JeuDetail[]);
  const l = (await radar.lignes([id]))[0];
  if (!d && !l) return `Jeu ${id} introuvable sur Roblox (privé ou supprimé ?).`;
  const det = await radar.detail(id);
  const nom = (d?.name ?? l!.nom).trim();
  const cree = d?.created ? Date.parse(d.created) : (l?.cree ?? 0);
  const maj = d?.updated ? Date.parse(d.updated) : (l?.maj ?? 0);
  const p: string[] = [
    `${nom} — par ${d?.creator?.name ?? l?.createur ?? '?'}${d?.genre_l1 || l?.genre ? ` · genre ${d?.genre_l1 || l?.genre}` : ''} · id ${id} · place ${d?.rootPlaceId ?? l?.placeId}`,
    `En ce moment : ${nombre(d?.playing ?? l?.joueurs ?? 0)} joueurs · ${nombre(d?.visits ?? l?.visites ?? 0)} visites · ${nombre(d?.favoritedCount ?? l?.favoris ?? 0)} favoris${l?.likes != null ? ` · ${Math.round(l.likes)} % J'aime (${nombre(l.votes)} votes)` : ''}`,
    `Créé ${depuis(cree)} · mis à jour ${depuis(maj)}${l?.sponsorise ? ' · vu en publicité cette semaine' : ''}`,
  ];
  if (!l) p.push('Pas encore suivi par le radar (pas d’historique) : il le sera à partir de maintenant s’il a au moins 20 joueurs.');
  else {
    p.push(
      `Radar : ${l.joursValides} jour(s) complets relevés${l.croissance !== null ? ` · croissance 7 j ${signe(l.croissance)}` : ' · croissance : trop tôt'}${l.pente !== null ? ` (${l.pente.toFixed(1).replace('.', ',')} % / jour)` : ''}${l.joursHausse ? ` · ${l.joursHausse} jour(s) de hausse de suite` : ''}${l.elan !== null ? ` · élan ${fois(l.elan)}` : ''}${l.pic !== null ? ` · pic du jour ${fois(l.pic)}` : ''}`,
    );
    p.push(
      `Estimations (barèmes de départ, pas des mesures) : va percer ${l.percer === null ? 'trop tôt' : `~${Math.round(l.percer)} %`}${l.percerRaisons.length ? ` (${l.percerRaisons.join(', ')})` : ''} · pic de bots ${Math.round(l.bots)} %${l.botsRaisons.length ? ` (${l.botsRaisons.join(', ')})` : ''}`,
    );
  }
  // Courbe : médianes par jour (résumés) puis relevés récents regroupés par jour.
  const parJour = new Map<number, number[]>();
  for (const [t, j] of det.releves) {
    const k = Math.floor(t / JOUR);
    parJour.set(k, [...(parJour.get(k) ?? []), j]);
  }
  const jours = [
    ...det.jours.map(([t, med]) => ({ t, v: med })),
    ...[...parJour].map(([k, v]) => ({ t: k * JOUR, v: [...v].sort((a, b) => a - b)[v.length >> 1] })),
  ].slice(-14);
  if (jours.length >= 2)
    p.push(`Joueurs (médiane par jour, ${jours.length} derniers jours) : ${jours.map((x) => nombre(x.v)).join(' → ')}`);
  if (det.semblables.length) {
    const tous = [l?.joueurs ?? d?.playing ?? 0, ...det.semblables.map((s) => s.joueurs)];
    const somme = tous.reduce((a, b) => a + b, 0);
    p.push(
      `Jeux semblables (mêmes mots dans le titre) : ${l?.semblables ?? det.semblables.length}${l?.partN1 != null ? `, le n°1 du groupe a ${pct(l.partN1, 0)} des joueurs` : ''} (somme ${nombre(somme)}) :`,
      ...det.semblables.slice(0, 8).map((s) => `  - ${s.nom} — ${nombre(s.joueurs)} joueurs · id ${s.id}`),
    );
  } else if (l) p.push('Jeux semblables : pas encore cherchés par le radar (utilise action « chercher » avec les mots du titre).');
  p.push(`Mots du titre : ${motsDuTitre(nom).join(', ') || '—'}`);
  return p.join('\n');
}

async function tendances(radar: RadarDistant, mot: string | undefined, n: number): Promise<string> {
  const l = await radar.tendances(mot, n);
  const themes = await radar.themesSuivis();
  const p = [
    mot ? `Jeux du thème « ${mot} » qui montent (radar) :` : 'Jeux qui montent selon le radar (moins de 4 mois, moins de 20 000 joueurs, hors pics suspects) :',
    ...(l.length
      ? l.map(
          (x, i) =>
            `${i + 1}. ${x.nom} — ${nombre(x.joueurs)} joueurs · ${age(x.cree)} · ${indicateurs(x) || 'trop tôt'}${x.semblables !== null ? ` · ${x.semblables} semblables` : ''}${x.partN1 !== null && x.semblables ? ` (n°1 ${pct(x.partN1, 0)})` : ''} · id ${x.id}`,
        )
      : ['(aucun pour l’instant : l’historique est peut-être trop court)']),
  ];
  if (!mot) {
    const montent = await radar.themesQuiMontent(10);
    if (montent.length)
      p.push(
        '',
        'Thèmes qui montent (mots des titres, jeux du radar additionnés, sans les jeux aux bots probables) :',
        ...montent.map(
          (th, i) =>
            `${i + 1}. « ${th.cle} »${th.aussi?.length ? ` (même vague que : ${th.aussi.join(', ')})` : ''} — ${th.jeux} jeux, ${nombre(th.joueurs)} joueurs${th.croissance7 !== null ? ` · 7 j ${signe(th.croissance7)}` : ''}${th.croissance24 !== null ? ` · 24 h ${signe(th.croissance24)}` : ''}${th.elan !== null ? ` · élan ${fois(th.elan)}` : ''} · ${th.jeunes} jeux de moins de 30 j (${pct(th.partJeunes, 0)} des joueurs) · n°1 ${th.n1.nom} (${pct(th.partN1, 0)})`,
        ),
      );
  }
  if (themes.length)
    p.push('', 'Thèmes suivis par l’utilisateur :', ...themes.map((t) => `- ${t.mot} : ${t.jeux} jeux, ${nombre(t.joueurs)} joueurs, ${fois(t.ratio)} depuis l’ajout, ${t.nouveaux} nouveaux jeux`));
  p.push('', await historique(radar));
  return p.join('\n');
}

const MOTS_INTERDITS = /roblox|blox|robux|free\s*robux|admin|hack|exploit/i;

async function noms(radar: RadarDistant, liste: string[]): Promise<string> {
  const p: string[] = ['Noms vérifiés dans la recherche Roblox (1 page = 40 jeux par nom) :'];
  for (const brut of liste.slice(0, 20)) {
    const nom = brut.trim();
    if (!nom) continue;
    const mots = motsDuTitre(nom);
    const trouves = await radar.chercher(nom, 1).catch(() => []);
    const exact = trouves.filter((g) => titrePropre(g.nom) === titrePropre(nom));
    const proches = trouves.filter((g) => mots.length && mots.every((m) => motsDuTitre(g.nom).includes(m))).sort((a, b) => b.joueurs - a.joueurs);
    const alertes: string[] = [];
    if (MOTS_INTERDITS.test(nom)) alertes.push('mot interdit ou risqué (Roblox / Blox / Robux / hack…)');
    if (nom.length > 30) alertes.push(`long (${nom.length} caractères)`);
    if (!/^[\x20-\x7e]+$/.test(nom)) alertes.push('caractères hors anglais simple');
    const somme = proches.reduce((s, g) => s + g.joueurs, 0);
    p.push(
      `- « ${nom} » : ${exact.length ? `${exact.length} jeu(x) au titre identique (${exact.map((g) => `${nombre(g.joueurs)} joueurs`).join(', ')})` : 'aucun titre identique'} · ${proches.length} jeu(x) avec tous ses mots${proches.length ? ` (${nombre(somme)} joueurs, le plus gros : ${proches[0].nom}, ${nombre(proches[0].joueurs)})` : ''}${alertes.length ? ` · ⚠ ${alertes.join(', ')}` : ''}`,
    );
  }
  p.push('', 'Rappel : la recherche Roblox lit le titre et ~160 premiers caractères de la description ; le filtre de noms de Roblox reste imprévisible (tester le nom dans Studio avant de s’y attacher).');
  return p.join('\n');
}

export async function marcheRoblox(radar: RadarDistant | null, d: DemandeMarche): Promise<string> {
  if (!radar) throw new Error('Le radar de Lupo n’a pas pu ouvrir sa base : marche_roblox est indisponible (voir le journal d’erreurs).');
  const n = Math.max(5, Math.min(50, Math.round(d.nombre ?? 25)));
  switch (d.action) {
    case 'chercher':
      if (!d.texte?.trim()) throw new Error('« texte » manquant : les mots-clés à chercher (ex. « steal a », « tsunami escape »).');
      return chercher(radar, d.texte.trim(), d.pages ?? 3, n);
    case 'jeu':
      if (!d.jeu?.trim()) throw new Error('« jeu » manquant : id du jeu, id de la place ou lien roblox.com/games/….');
      return ficheJeu(radar, d.jeu.trim());
    case 'tendances':
      return tendances(radar, d.texte?.trim() || undefined, n);
    case 'noms':
      if (!d.noms?.length) throw new Error('« noms » manquant : la liste des noms à vérifier (20 au plus).');
      return noms(radar, d.noms);
  }
}
