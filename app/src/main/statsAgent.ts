// Outil `stats_jeu` des agents : les chiffres du jeu publié en texte court (skill diagnostic).
import type { Mesure, RepereStat, StatsJeu } from '../shared/stats';
import { REPERES, avantApres, comparerDernieresVersions, couleurDe, entre, finDesDonnees, plusGrosseFuite, premierProbleme, resumer, versionsJouees } from '../shared/stats';

const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const n0 = (x: number) => nf.format(Math.round(x));
const pct = (x: number) => `${nf1.format(x * 100)} %`;
const pts = (x: number) => `${x >= 0 ? '+' : '−'}${nf1.format(Math.abs(x) * 100)} pts`;
const min = (x: number) => `${nf1.format(x)} min`;
const MOTS_COULEUR = { vert: 'au-dessus de la moyenne', orange: 'sous la moyenne', rouge: 'fragile', gris: 'pas assez de joueurs pour juger' };

function mesure(m: Mesure | null, cle: 'j1' | 'j7' | 'j30'): string {
  if (!m) return 'pas encore mesuré';
  const r = REPERES[cle];
  const n = m.n != null ? ` sur ${n0(m.n)} nouveaux joueurs` : '';
  const marge = m.marge != null ? ` (±${nf1.format(m.marge * 100)} pts)` : '';
  return `${pct(m.p)}${marge}${n} → ${MOTS_COULEUR[couleurDe(cle, m.p, m.n)]} (médiane ${pct(r.mediane)}, top 1 % ${pct(r.top)})`;
}

export interface DemandeStatsAgent {
  jours?: number;
  /** Date « AAAA-MM-JJ » : avant / après cette date (14 jours de chaque côté). */
  depuis?: string;
  /** Joindre les chiffres jour par jour. */
  parJour?: boolean;
}

export function texteStats(st: StatsJeu, reperes: RepereStat[], d: DemandeStatsAgent): string {
  const jours = Math.min(90, Math.max(7, Math.round(d.jours ?? 28)));
  const r = resumer(st, jours);
  const l: string[] = [];
  l.push(`Statistiques Roblox de « ${st.nom ?? st.universeId} » (univers ${st.universeId}), relevées ${st.date.slice(0, 16).replace('T', ' ')} UTC.`);
  l.push(`Période : ${r.debut} → ${r.fin} (${jours} j ; Roblox a ~3 jours de retard ; J1 d'un jour se lit 2 jours après, J7 8 jours après).`);
  l.push('');
  l.push('## Résumé');
  l.push(`- Joueurs actifs par jour : ${r.actifs != null ? n0(r.actifs) : '?'} ; nouveaux ${n0(r.nouveaux)}, revenants ${n0(r.revenants)}${r.partNouveaux != null ? ` (${pct(r.partNouveaux)} de nouveaux${r.partNouveaux > 0.5 ? ' : presque personne ne revient' : ''})` : ''}`);
  l.push(`- Retour J1 : ${mesure(r.j1, 'j1')}`);
  l.push(`- Retour J7 : ${mesure(r.j7, 'j7')}`);
  l.push(`- Retour J30 : ${mesure(r.j30, 'j30')}`);
  if (r.session != null)
    l.push(`- Durée moyenne d'une partie : ${min(r.session)} → ${MOTS_COULEUR[couleurDe('session', r.session)]} (0-6 min fragile, 7-18 moyen, ≥ 19 comme les hits ; c'est une moyenne, la médiane est plus basse)`);
  if (r.tempsParJoueur != null) l.push(`- Temps de jeu par joueur et par jour : ${min(r.tempsParJoueur)}`);
  if (r.impressions)
    l.push(`- Découverte : ${n0(r.impressions)} joueurs ont vu le jeu → ${n0(r.clics)} ont cliqué (${pct(r.clics / r.impressions)}) → ${n0(r.parties)} ont joué`);
  else if (r.parties) l.push(`- Joueurs qui ont lancé une partie : ${n0(r.parties)}`);
  l.push(`- Argent : ${n0(r.payeurs)} paiements de joueurs (somme des payeurs par jour), ${n0(r.robux)} Robux`);
  if (r.plantages != null || r.oom) l.push(`- Technique : ${r.plantages != null ? `${nf1.format(r.plantages)} plantages pour 15 min de jeu (moyenne)` : ''}${r.oom ? ` ; ${n0(r.oom)} sorties mémoire` : ''}`);

  if (st.plateformes.length) {
    l.push('');
    l.push('## Par plateforme (28 derniers jours)');
    for (const p of st.plateformes)
      l.push(
        `- ${p.nom} : ${p.part != null ? `${pct(p.part)} des joueurs` : '?'}${p.session != null ? ` · parties ${min(p.session)}` : ''}${p.j1 != null ? ` · J1 ${pct(p.j1)}${p.nouveaux ? ` (${n0(p.nouveaux)} nouveaux)` : ''}` : ''}${p.fps != null ? ` · ${n0(p.fps)} images/s` : ''}`,
      );
  }
  if (st.sources.length) {
    const tout = st.sources.reduce((a, s) => a + s.v, 0);
    l.push('');
    l.push(`## D'où viennent les joueurs (28 j) : ${st.sources.map((s) => `${s.nom} ${pct(s.v / tout)}`).join(', ')}`);
    if (st.sources[0]?.nom === 'SponsoredAds') l.push('(Les joueurs venus d’une pub ne comptent pas pour les recommandations de Roblox.)');
  }
  if (st.pays.length) l.push(`## Pays principaux (28 j) : ${st.pays.map((s) => s.nom).join(', ')}`);

  const versions = versionsJouees(st);
  if (versions.length) {
    l.push('');
    l.push('## Par version de la place de départ (28 j ; dates = premier et dernier jour joué)');
    for (const v of versions.slice(-6))
      l.push(
        `- v${v.version} : ${v.debut} → ${v.fin} (${v.jours} j)${v.fps != null ? ` · ${n0(v.fps)} images/s` : ''}${v.plantages != null ? ` · ${v.plantages.toFixed(3)} plantages / 15 min` : ''}${v.oom ? ` · ${n0(v.oom)} sorties mémoire` : ''}${v.pic != null ? ` · ${nf1.format(v.pic)} joueurs en même temps au plus fort` : ''}`,
      );
    const e = comparerDernieresVersions(st);
    if (e)
      l.push(
        `Dernière contre précédente : ${e.verdict === 'pire' ? `MOINS BIEN (${e.raison === 'fps' ? 'images/s' : 'plantages'}) → regarder ce que la v${e.derniere.version} a changé, ou revenir à la v${e.precedente.version} (Version History, puis publier)` : e.verdict === 'mieux' ? 'mieux' : e.verdict === 'pareil' ? 'pareil' : 'pas assez de jours pour juger'}.`,
      );
  }

  const ent = st.entonnoirs ?? [];
  const eco = st.economie ?? [];
  const evs = st.evenements ?? [];
  l.push('');
  if (!ent.length && !eco.length && !evs.length)
    l.push(
      st.entonnoirs === undefined
        ? '## AnalyticsService : pas encore relu (actualiser).'
        : "## AnalyticsService : le jeu n'envoie ni entonnoir, ni économie, ni événement perso (28 j). Proposer de poser le suivi (skill lupo:statistiques) : premiers pas, monnaie gagnée / dépensée, 3-5 événements.",
    );
  else {
    l.push('## Envoyé par le jeu avec AnalyticsService (28 j)');
    for (const e of ent) {
      const f = plusGrosseFuite(e);
      l.push(`- Entonnoir « ${e.nom} » : ${e.etapes.map((x, i) => `${i + 1}. ${x.nom} ${n0(x.joueurs)}`).join(' → ')}`);
      if (f) l.push(`  Plus grosse fuite : « ${f.de} » → « ${f.a} » perd ${pct(f.perte)} (${n0(f.avant)} → ${n0(f.apres)}) ; ${pct(f.finissent)} vont jusqu'au bout.`);
    }
    if (!ent.length) l.push('- Aucun entonnoir.');
    for (const m of eco) {
      l.push(
        `- Monnaie « ${m.nom} » : gagné ${n0(m.gagne)}, dépensé ${n0(m.depense)}${m.gagne ? ` (${pct(m.depense / m.gagne)} de ce qui est gagné ; très bas = la monnaie s'accumule, il manque des puits)` : ''}`,
      );
      if (m.raisons.length) l.push(`  Par raison : ${m.raisons.map((x) => `${x.flux === 'Source' ? '+' : '−'}${x.nom} ${n0(x.v)}`).join(', ')}`);
      if (m.achats.length) l.push(`  Achats : ${m.achats.map((x) => `${x.nom} ${n0(x.v)}`).join(', ')}`);
    }
    if (!eco.length) l.push('- Aucune économie suivie.');
    for (const e of evs)
      l.push(`- Événement « ${e.nom} » : ${n0(e.fois)} fois${e.joueurs != null ? `, ${n0(e.joueurs)} joueurs` : ''}${e.champs.length ? ` ; champ 1 : ${e.champs.map((c) => `${c.nom} ${n0(c.v)}`).join(', ')}` : ''}`);
    if (!evs.length) l.push('- Aucun événement perso.');
  }

  const pb = premierProbleme(st, r);
  l.push('');
  l.push('## Premier problème selon l’ordre du skill diagnostic (calcul automatique, à confirmer en lisant le code)');
  const v = pb.valeurs;
  const texte: Record<typeof pb.etape, () => string> = {
    donnees: () => `Pas assez de joueurs pour conclure : ${v.nouveaux} nouveaux joueurs sur la période (il en faut au moins ${v.besoin}).`,
    mobile: () =>
      v.session != null
        ? `${v.plateforme} (${pct(Number(v.part))} des joueurs) : parties de ${min(Number(v.session))} contre ${min(Number(v.sessionPc))} sur ordinateur → interface, contrôles ou performance sur mobile.`
        : `${v.plateforme} : J1 ${pct(Number(v.j1))} contre ${pct(Number(v.j1Pc))} sur ordinateur (écart sûr) → interface, contrôles ou performance sur mobile.`,
    version: () =>
      v.raison === 'fps'
        ? `La v${v.version} rame plus que la v${v.precedente} : ${n0(Number(v.avant))} → ${n0(Number(v.apres))} images/s → ce que cette publication a ajouté (map, effets, boucles).`
        : `La v${v.version} plante plus que la v${v.precedente} : ${Number(v.avant).toFixed(3)} → ${Number(v.apres).toFixed(3)} plantages / 15 min → ce que cette publication a ajouté, ou retour à la version d'avant.`,
    technique: () => `${v.oom} sorties mémoire sur la période → map / scripts trop lourds.`,
    j1: () =>
      `J1 fragile (${pct(Number(v.j1))} sur ${n0(Number(v.n))} nouveaux joueurs) → début du jeu / premiers pas.${v.fuite != null ? ` Entonnoir « ${v.entonnoir} » : l'étape « ${v.fuite} » perd ${pct(Number(v.perte))} des joueurs → commencer par elle.` : ''}`,

    j7: () => `J1 correct (${pct(Number(v.j1))}) mais J7 fragile (${pct(Number(v.j7))}) → objectifs à court / moyen terme.`,
    j30: () => `J7 correct (${pct(Number(v.j7))}) mais J30 fragile (${pct(Number(v.j30))}) → contenu de fin.`,
    argent: () => `${n0(Number(v.actifs))} joueurs par jour et aucun payeur → offre invisible ou trop tard (regarder les pays d'abord).`,
    aucun: () =>
      v.fuite != null
        ? `Rien de rouge dans les chiffres disponibles. Pour viser plus haut : entonnoir « ${v.entonnoir} », l'étape « ${v.fuite} » perd ${pct(Number(v.perte))} des joueurs.`
        : 'Rien de rouge dans les chiffres disponibles : chercher la plus grosse fuite dans l’entonnoir (lupo:statistiques) ou viser plus haut que la médiane.',
  };
  l.push(texte[pb.etape]());

  if (reperes.length) {
    l.push('');
    l.push('## Dates marquées (versions publiées, corrections du journal, publication vue chez Roblox)');
    for (const x of reperes.slice(-8)) l.push(`- ${x.date} : ${x.titre} (${x.type})`);
  }
  const date = d.depuis ?? reperes.filter((x) => x.date >= st.debut).at(-1)?.date;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const a = avantApres(st, date);
    l.push('');
    l.push(`## Avant / après le ${date} (joueurs arrivés ${a.jours} jours avant contre ${a.jours} jours après)`);
    const j = (m: Mesure | null) => (m ? `${pct(m.p)}${m.n != null ? ` (${n0(m.n)} nouveaux)` : ''}` : '—');
    l.push(`- J1 : ${j(a.avant.j1)} → ${j(a.apres.j1)}${a.j1 ? ` : écart ${pts(a.j1.ecart)}${a.j1.marge != null ? `, marge ±${nf1.format(a.j1.marge * 100)} pts` : ''} → ${a.j1.verdict === 'incertain' ? 'pas assez de données pour conclure' : a.j1.verdict === 'mieux' ? 'mieux (écart sûr)' : 'moins bien (écart sûr)'}` : ''}`);
    l.push(`- Joueurs actifs par jour : ${a.avant.actifs != null ? n0(a.avant.actifs) : '—'} → ${a.apres.actifs != null ? n0(a.apres.actifs) : '—'}`);
    l.push(`- Durée d'une partie : ${a.avant.session != null ? min(a.avant.session) : '—'} → ${a.apres.session != null ? min(a.apres.session) : '—'}`);
    if (a.attendre > 0) l.push(`- Encore ~${a.attendre} jour(s) avant d'avoir ${a.jours} jours de J1 après cette date.`);
  }

  if (d.parJour) {
    const fin = finDesDonnees(st);
    const debut = r.debut;
    const cles = ['actifs', 'nouveaux', 'j1', 'session', 'impressions', 'parties', 'robux'] as const;
    const parJour = new Map<string, Record<string, number>>();
    for (const c of cles) for (const p of entre(st.series[c], debut, fin)) (parJour.get(p.t) ?? parJour.set(p.t, {}).get(p.t)!)[c] = p.v;
    l.push('');
    l.push(`## Jour par jour (${cles.join(' | ')} ; j1 en %)`);
    for (const [t, o] of [...parJour].sort(([a], [b]) => (a < b ? -1 : 1)))
      l.push(`${t} | ${cles.map((c) => (o[c] == null ? '—' : c === 'j1' ? nf1.format(o[c] * 100) : c === 'session' ? nf1.format(o[c]) : n0(o[c]))).join(' | ')}`);
  }

  const refus = Object.entries(st.indisponibles);
  if (refus.length) {
    l.push('');
    l.push(`Chiffres refusés par Roblox (normal pour un petit jeu ou une métrique pas ouverte au compte) : ${refus.map(([k, m]) => `${k} (${m.slice(0, 80)})`).join(' ; ')}`);
  }
  return l.join('\n');
}
