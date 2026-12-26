import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Projet } from '../shared/api';
import type { Couleur, EntonnoirStat, EtatStats, Mesure, PointStat, ProblemeStat, RepereStat, ResumeStats, StatsJeu } from '../shared/stats';
import {
  NOUVEAUX_MIN,
  REPERES,
  avantApres,
  comparerDernieresVersions,
  couleurDe,
  decaler,
  entre,
  finDesDonnees,
  msDe,
  plusGrosseFuite,
  premierProbleme,
  resumer,
  versionsJouees,
  JOUR_MS,
} from '../shared/stats';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { Annonces } from './Annonces';
import { Pubs } from './Pubs';
import { ErreursJoueurs } from './ErreursJoueurs';
import { demanderAgent, prendreOngletStats } from './demandesAgent';
import { IEtincelle, IExterne, IGlobe, IHistorique, IPlume, IStats, ISync } from './icones';
import { langueActuelle, t } from './i18n';

type Aller = { section: 'agents' } | { compagnon: 'roblox' | 'versions' };

const locale = () => (langueActuelle() === 'en' ? 'en-US' : 'fr-FR');
const nombre = (x: number, d = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: d }).format(x);
const pct = (x: number, d = 1) => `${nombre(x * 100, d)} %`;
const minutes = (x: number) => t('{n} min', { n: nombre(x, 1) });
const dateCourte = (jour: string) => new Date(msDe(jour)).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });

function ilYA(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return t('à l’instant');
  if (m < 60) return t('il y a {n} min', { n: m });
  const h = Math.round(m / 60);
  return h < 48 ? t('il y a {n} h', { n: h }) : t('il y a {n} j', { n: Math.round(h / 24) });
}

const NOMS_PLATEFORMES: Record<string, string> = {
  Computer: 'Ordinateur',
  Phone: 'Téléphone',
  Tablet: 'Tablette',
  Console: 'Console',
  VR: 'Casque VR',
  Web: 'Navigateur',
};
const nomPlateforme = (n: string) => (NOMS_PLATEFORMES[n] ? t(NOMS_PLATEFORMES[n]) : n);

const NOMS_SOURCES: Record<string, string> = {
  SponsoredAds: 'Pubs sponsorisées',
  ContinueToPlay: 'Continuer à jouer',
  Friends: 'Amis',
  Search: 'Recherche',
  Others: 'Autres',
  HomeRecommendations: 'Recommandés (accueil)',
  Recommendations: 'Recommandés',
  ExternalLink: 'Lien externe',
};
const nomSource = (n: string) => (NOMS_SOURCES[n] ? t(NOMS_SOURCES[n]) : n.replace(/([a-z])([A-Z])/g, '$1 $2'));

function nomPays(code: string): string {
  try {
    return new Intl.DisplayNames([locale()], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Titre d'une date marquée, traduit pour celles que Lupo écrit lui-même. */
function titreRepere(r: RepereStat): string {
  if (r.type === 'version') return t('Version {n} en ligne', { n: r.titre.match(/\d+/)?.[0] ?? '?' });
  if (r.type === 'roblox') return t('Publication sur Roblox');
  return r.titre;
}

/** Plantages pour 15 min de jeu (chiffre de Roblox, souvent 0). */
const plantages = (v: number) => nombre(v, v > 0 && v < 0.1 ? 3 : 2);

const MOT_COULEUR: Record<Couleur, string> = { vert: 'Bon', orange: 'Moyen', rouge: 'Fragile', gris: 'Peu de joueurs' };
const ton = (c: Couleur) => (c === 'vert' ? 'ton-ok' : c === 'orange' ? 'ton-attente' : c === 'rouge' ? 'ton-erreur' : '');

/** Largeur d'un élément (courbes en pixels réels : points ronds, traits nets). */
function useLargeur<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [l, setL] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setL(Math.max(200, e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, l] as const;
}

interface SerieCourbe {
  nom: string;
  pts: PointStat[];
  classe: 'principale' | 'seconde';
  aire?: boolean;
}

/** Courbe par jour, un seul axe, survol = trait vertical + bulle. Repères = traits pointillés (versions, corrections). */
function Courbe({
  series,
  debut,
  fin,
  format,
  reference,
  reperes,
  detail,
}: {
  series: SerieCourbe[];
  debut: string;
  fin: string;
  format: (v: number) => string;
  reference?: { v: number; nom: string };
  reperes: RepereStat[];
  detail?: (jour: string) => string | undefined;
}) {
  const [ref, L] = useLargeur<HTMLDivElement>();
  const [survol, setSurvol] = useState<string | null>(null);
  const H = 190;
  const marge = { g: 46, d: 10, h: 12, b: 24 };
  const jours = Math.max(1, Math.round((msDe(fin) - msDe(debut)) / JOUR_MS));
  const x = (jour: string) => marge.g + ((msDe(jour) - msDe(debut)) / JOUR_MS / jours) * (L - marge.g - marge.d);
  const tous = series.flatMap((s) => s.pts.map((p) => p.v));
  const max = Math.max(...tous, reference?.v ?? 0, 1e-9) * 1.12;
  const y = (v: number) => H - marge.b - (v / max) * (H - marge.h - marge.b);
  // Jours manquants (aucun nouveau joueur ce jour-là) : la ligne s'interrompt au lieu de relier deux jours éloignés.
  const chemin = (pts: PointStat[]) =>
    pts.map((p, i) => `${i && pts[i - 1].t === decaler(p.t, -1) ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const graduations = [0, max / 2 / 1.12, max / 1.12];
  const visibles = reperes.filter((r) => r.date >= debut && r.date <= fin);

  const bouger = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = Math.round(((e.clientX - r.left - marge.g) / (L - marge.g - marge.d)) * jours);
    setSurvol(k < 0 || k > jours ? null : decaler(debut, k));
  };
  const valeurs = survol ? series.map((s) => ({ s, p: s.pts.find((p) => p.t === survol) })) : [];
  const reperesJour = survol ? visibles.filter((r) => r.date === survol) : [];

  if (!tous.length) return <div className="st-courbe vide">{t('Pas encore de chiffres sur cette période.')}</div>;
  return (
    <div className="st-courbe" ref={ref}>
      <svg width={L} height={H} onPointerMove={bouger} onPointerLeave={() => setSurvol(null)} role="img">
        {graduations.map((g) => (
          <g key={g}>
            <line x1={marge.g} x2={L - marge.d} y1={y(g)} y2={y(g)} className="grille" />
            <text x={marge.g - 8} y={y(g) + 3.5} className="axe" textAnchor="end">
              {format(g)}
            </text>
          </g>
        ))}
        {reference && reference.v < max && (
          <g>
            <line x1={marge.g} x2={L - marge.d} y1={y(reference.v)} y2={y(reference.v)} className="reference" />
            <text x={L - marge.d} y={y(reference.v) - 5} className="axe" textAnchor="end">
              {reference.nom}
            </text>
          </g>
        )}
        {visibles.map((r) => (
          <g key={`${r.date}${r.type}`} className={`repere ${r.type}`}>
            <line x1={x(r.date)} x2={x(r.date)} y1={marge.h} y2={H - marge.b} />
            <circle cx={x(r.date)} cy={marge.h} r={4} />
          </g>
        ))}
        {series.map((s) =>
          s.pts.length ? (
            <g key={s.nom} className={`serie ${s.classe}`}>
              {s.aire && <path d={`${chemin(s.pts)} L${x(s.pts.at(-1)!.t)},${H - marge.b} L${x(s.pts[0].t)},${H - marge.b} Z`} className="aire" />}
              <path d={chemin(s.pts)} className="trait" />
              {s.pts
                .filter((p, i) => s.pts[i - 1]?.t !== decaler(p.t, -1) && s.pts[i + 1]?.t !== decaler(p.t, 1))
                .map((p) => (
                  <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r={3} className={`point ${s.classe}`} />
                ))}
            </g>
          ) : null,
        )}
        {[debut, decaler(debut, Math.round(jours / 2)), fin].map((j, i) => (
          <text key={j} x={x(j)} y={H - 6} className="axe" textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>
            {dateCourte(j)}
          </text>
        ))}
        {survol && (
          <g>
            <line x1={x(survol)} x2={x(survol)} y1={marge.h} y2={H - marge.b} className="curseur" />
            {valeurs.map(({ s, p }) => p && <circle key={s.nom} cx={x(survol)} cy={y(p.v)} r={4.5} className={`point ${s.classe}`} />)}
          </g>
        )}
      </svg>
      {survol && (
        <div className="st-bulle" style={{ left: Math.min(Math.max(x(survol) + 12, 0), L - 200) }}>
          <b>{dateCourte(survol)}</b>
          {valeurs.map(({ s, p }) => (
            <div key={s.nom} className="ligne">
              <span className={`st-cle ${s.classe}`} />
              <span>{s.nom}</span>
              <span className="v">{p ? format(p.v) : '—'}</span>
            </div>
          ))}
          {detail?.(survol) && <div className="gris">{detail(survol)}</div>}
          {valeurs.some(({ p }) => p?.s === 'estime') && <div className="gris">{t('Chiffre provisoire de Roblox')}</div>}
          {reperesJour.map((r) => (
            <div key={r.type} className="repere-bulle">
              {r.type === 'correction' ? <IEtincelle width={11} height={11} /> : <IPlume width={11} height={11} />} {titreRepere(r)}
            </div>
          ))}
        </div>
      )}
      {series.length > 1 && (
        <div className="st-legende">
          {series.map((s) => (
            <span key={s.nom}>
              <span className={`st-cle ${s.classe}`} />
              {s.nom}
            </span>
          ))}
          {visibles.length > 0 && (
            <span>
              <span className="st-cle repere" />
              {t('Version publiée / correction')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Tuile({ titre, valeur, detail, couleur, aide }: { titre: string; valeur: string; detail?: ReactNode; couleur?: Couleur; aide?: string }) {
  return (
    <div className={`st-tuile ${couleur ? ton(couleur) : ''}`} title={aide}>
      <div className="st-tuile-tete">
        <span>{titre}</span>
        {couleur && (
          <span className={`tj-etat ${ton(couleur)}`}>
            <span className="point" />
            {t(MOT_COULEUR[couleur])}
          </span>
        )}
      </div>
      <div className="st-valeur">{valeur}</div>
      {detail && <div className="st-detail">{detail}</div>}
    </div>
  );
}

function tuileRetention(titre: string, cle: 'j1' | 'j7' | 'j30', m: Mesure | null) {
  const r = REPERES[cle];
  const aide = t('Joueurs revenus après leur 1re partie. Repères (plus de 500 jeux Roblox) : moyenne {m}, top 1 % {top}, fragile sous {f}.', {
    m: pct(r.mediane),
    top: pct(r.top),
    f: pct(r.fragile),
  });
  if (!m) return <Tuile titre={titre} valeur="—" detail={t('Pas encore mesuré')} aide={aide} />;
  return (
    <Tuile
      titre={titre}
      valeur={pct(m.p)}
      couleur={couleurDe(cle, m.p, m.n)}
      aide={aide}
      detail={
        <>
          {m.marge != null && <span className="mono">±{nombre(m.marge * 100, 1)} pts</span>}
          {m.n != null && <span>{t('{n} nouveaux joueurs', { n: nombre(m.n) })}</span>}
        </>
      }
    />
  );
}

/** Phrase du premier problème (même ordre que le skill diagnostic). */
function texteProbleme(p: ProblemeStat): { titre: string; detail: string; couleur: Couleur } {
  const v = p.valeurs;
  switch (p.etape) {
    case 'donnees':
      return {
        titre: t('Pas encore assez de joueurs pour conclure'),
        detail: t('{n} nouveaux joueurs sur la période : il en faut au moins {b} pour juger le retour des joueurs.', { n: v.nouveaux, b: v.besoin }),
        couleur: 'gris',
      };
    case 'mobile':
      return v.session != null
        ? {
            titre: t('Les parties sont bien plus courtes sur {p}', { p: nomPlateforme(String(v.plateforme)).toLowerCase() }),
            detail: t('{s} contre {pc} sur ordinateur, et {part} des joueurs y jouent : interface, contrôles ou performance à revoir sur mobile.', {
              s: minutes(Number(v.session)),
              pc: minutes(Number(v.sessionPc)),
              part: pct(Number(v.part), 0),
            }),
            couleur: 'rouge',
          }
        : {
            titre: t('Les joueurs sur {p} reviennent beaucoup moins', { p: nomPlateforme(String(v.plateforme)).toLowerCase() }),
            detail: t('Retour J1 {j} contre {pc} sur ordinateur : interface, contrôles ou performance à revoir sur mobile.', {
              j: pct(Number(v.j1)),
              pc: pct(Number(v.j1Pc)),
            }),
            couleur: 'rouge',
          };
    case 'version':
      return v.raison === 'fps'
        ? {
            titre: t('La version {n} rame plus que la {p}', { n: v.version, p: v.precedente }),
            detail: t('{a} images par seconde avant, {b} depuis cette publication : regarde ce qu’elle a ajouté (map, effets, scripts en boucle).', {
              a: nombre(Number(v.avant)),
              b: nombre(Number(v.apres)),
            }),
            couleur: 'rouge',
          }
        : {
            titre: t('La version {n} plante plus que la {p}', { n: v.version, p: v.precedente }),
            detail: t('{a} plantages pour 15 min de jeu avant, {b} depuis cette publication : regarde ce qu’elle a ajouté, ou reviens à la version d’avant.', {
              a: plantages(Number(v.avant)),
              b: plantages(Number(v.apres)),
            }),
            couleur: 'rouge',
          };
    case 'technique':
      return { titre: t('Le jeu manque de mémoire'), detail: t('{n} sorties mémoire sur la période : map ou scripts trop lourds.', { n: v.oom }), couleur: 'rouge' };
    case 'j1':
      return {
        titre: t('Presque personne ne revient le lendemain'),
        detail:
          v.fuite != null
            ? t('Retour J1 {j} (moyenne des jeux : 10 %). Dans l’entonnoir « {f} », l’étape « {e} » perd {p} des joueurs : commence par là.', {
                j: pct(Number(v.j1)),
                f: String(v.entonnoir),
                e: String(v.fuite),
                p: pct(Number(v.perte), 0),
              })
            : t('Retour J1 {j} (moyenne des jeux : 10 %) : le début du jeu perd les joueurs.', { j: pct(Number(v.j1)) }),
        couleur: 'rouge',
      };
    case 'j7':
      return {
        titre: t('Les joueurs ne restent pas une semaine'),
        detail: t('J1 correct ({j1}) mais J7 fragile ({j7}) : il manque des objectifs à court et moyen terme.', { j1: pct(Number(v.j1)), j7: pct(Number(v.j7)) }),
        couleur: 'orange',
      };
    case 'j30':
      return {
        titre: t('Les joueurs ne restent pas un mois'),
        detail: t('J7 correct ({j7}) mais J30 fragile ({j30}) : il manque du contenu de fin.', { j7: pct(Number(v.j7)), j30: pct(Number(v.j30)) }),
        couleur: 'orange',
      };
    case 'argent':
      return {
        titre: t('Personne n’achète'),
        detail: t('{n} joueurs par jour et aucun payeur : offre invisible ou proposée trop tard.', { n: nombre(Number(v.actifs)) }),
        couleur: 'orange',
      };
    default:
      return {
        titre: t('Rien d’alarmant dans les chiffres'),
        detail:
          v.fuite != null
            ? t('Pour viser plus haut : dans l’entonnoir « {f} », l’étape « {e} » perd {p} des joueurs.', { f: String(v.entonnoir), e: String(v.fuite), p: pct(Number(v.perte), 0) })
            : t('Prochaine étape : mesurer où les joueurs abandonnent (entonnoir) pour viser plus haut.'),
        couleur: 'vert',
      };
  }
}

const DEMANDE_SUIVI =
  'Charge lupo:statistiques. Mon jeu n’envoie encore rien à AnalyticsService : pose le suivi (module Stats) — l’entonnoir des premiers pas, l’économie (monnaie gagnée et dépensée, avec les objets achetés) et 3 à 5 événements utiles pour ce jeu. Dis-moi ensuite comment vérifier que les chiffres arrivent (onglet Statistiques de Lupo, environ un jour après la publication).';
const DEMANDE_FUITE =
  'Charge lupo:diagnostic. Dans l’entonnoir « {f} » de mon jeu, l’étape « {e} » perd {p} des joueurs ({a} → {b}). Vérifie avec stats_jeu, lis le code de cette étape, propose-moi la correction (une, deux au maximum), puis note-la dans Diagnostic/journal.md avec la date de retour.';

const DEMANDE_DIAGNOSTIC =
  'Charge lupo:diagnostic. Lis les chiffres de mon jeu avec stats_jeu (28 derniers jours), trouve LE problème qui fait partir les joueurs, lis le code concerné et propose-moi la correction (une, deux au maximum).';
const DEMANDE_CORRECTION =
  'Charge lupo:diagnostic. L’onglet Statistiques de Lupo dit : « {titre} — {detail} ». Vérifie avec stats_jeu, lis le code concerné, propose-moi la correction (une, deux au maximum), puis note-la dans Diagnostic/journal.md avec la date de retour.';

function Repartition({ lignes }: { lignes: { nom: string; part: number; info?: string }[] }) {
  return (
    <ul className="st-barres">
      {lignes.map((l) => (
        <li key={l.nom}>
          <span className="nom">{l.nom}</span>
          <span className="barre">
            <span style={{ width: `${Math.max(1.5, l.part * 100)}%` }} />
          </span>
          <span className="v">{pct(l.part, 0)}</span>
          {l.info !== undefined && <span className="info">{l.info}</span>}
        </li>
      ))}
    </ul>
  );
}

function AvantApresBloc({ st, reperes }: { st: StatsJeu; reperes: RepereStat[] }) {
  const choix = reperes.filter((r) => r.date >= st.debut).slice(-6);
  const [date, setDate] = useState<string | null>(null);
  const d = date ?? choix.at(-1)?.date ?? null;
  const a = useMemo(() => (d ? avantApres(st, d) : null), [st, d]);
  if (!choix.length)
    return (
      <p className="st-vide">
        {t(
          'Aucune date marquée : publie depuis Lupo (panneau Versions → Publier) ou demande une correction à l’agent (il la note dans Diagnostic/journal.md). Lupo comparera alors les joueurs arrivés avant et après.',
        )}
      </p>
    );
  const ligne = (nom: string, av: string, ap: string, verdict?: ReactNode) => (
    <div className="st-aa-ligne">
      <span className="nom">{nom}</span>
      <span className="mono">{av}</span>
      <span className="fleche">→</span>
      <span className="mono fort">{ap}</span>
      <span className="verdict">{verdict}</span>
    </div>
  );
  const j = (m: Mesure | null) => (m ? pct(m.p) : '—');
  return (
    <>
      <div className="st-pilules">
        {choix.map((r) => (
          <button key={`${r.date}${r.type}`} className={`st-pilule ${r.date === d ? 'actif' : ''}`} onClick={() => setDate(r.date)} title={r.titre}>
            {r.type === 'correction' ? <IEtincelle width={12} height={12} /> : <IPlume width={12} height={12} />}
            {dateCourte(r.date)}
            <span className="titre">{titreRepere(r)}</span>
          </button>
        ))}
      </div>
      {a && (
        <div className="st-aa">
          <div className="st-aa-tete">
            {t('Joueurs arrivés {n} jours avant / après le {d}', { n: a.jours, d: dateCourte(a.date) })}
          </div>
          {ligne(
            t('Retour J1'),
            j(a.avant.j1),
            j(a.apres.j1),
            a.j1 ? (
              <span className={`tj-etat ${a.j1.verdict === 'mieux' ? 'ton-ok' : a.j1.verdict === 'moins' ? 'ton-erreur' : ''}`} title={a.j1.marge != null ? t('Marge de l’écart : ±{m} pts', { m: nombre(a.j1.marge * 100, 1) }) : undefined}>
                <span className="point" />
                {a.j1.verdict === 'mieux' ? t('Mieux') : a.j1.verdict === 'moins' ? t('Moins bien') : t('Pas assez de données')}
              </span>
            ) : null,
          )}
          {ligne(t('Joueurs par jour'), a.avant.actifs != null ? nombre(a.avant.actifs) : '—', a.apres.actifs != null ? nombre(a.apres.actifs) : '—')}
          {ligne(t('Durée d’une partie'), a.avant.session != null ? minutes(a.avant.session) : '—', a.apres.session != null ? minutes(a.apres.session) : '—')}
          {ligne(t('Nouveaux joueurs'), nombre(a.avant.nouveaux), nombre(a.apres.nouveaux))}
          {a.attendre > 0 && <p className="st-note">{t('Encore ~{n} jours avant d’avoir {j} jours de retour J1 après cette date.', { n: a.attendre, j: a.jours })}</p>}
        </div>
      )}
    </>
  );
}

/** Images/s, plantages et joueurs de chaque version de la place de départ, la dernière comparée à la précédente. */
function ParVersion({ st }: { st: StatsJeu }) {
  const versions = versionsJouees(st);
  if (!versions.length)
    return (
      <p className="st-vide">
        {st.versions
          ? t('Pas encore de chiffres par version : il faut des joueurs sur le jeu publié (Roblox garde 28 jours).')
          : t('Actualise pour lire les chiffres par version.')}
      </p>
    );
  const e = comparerDernieresVersions(st);
  const pcFps = (x: number) => `${x >= 0 ? '+' : '−'}${nombre(Math.abs(x) * 100, 0)} %`;
  const lignes = versions.slice(-6).reverse();
  return (
    <>
      <div className="st-versions">
        <div className="st-versions-ligne tete">
          <span>{t('Version')}</span>
          <span>{t('Jouée')}</span>
          <span>{t('Images/s')}</span>
          <span>{t('Plantages / 15 min')}</span>
          <span>{t('Joueurs en même temps')}</span>
        </div>
        {lignes.map((v, i) => (
          <div key={v.version} className={`st-versions-ligne ${i === 0 ? 'derniere' : ''}`}>
            <span className="mono fort">v{v.version}</span>
            <span>
              {dateCourte(v.debut)}
              {v.fin !== v.debut && ` → ${dateCourte(v.fin)}`}
              <span className="gris"> · {t('{n} j', { n: v.jours })}</span>
            </span>
            <span className="mono">{v.fps != null ? nombre(v.fps) : '—'}</span>
            <span className="mono">
              {v.plantages != null ? plantages(v.plantages) : '—'}
              {v.oom ? <span className="orange"> · {t('{n} sorties mémoire', { n: nombre(v.oom) })}</span> : null}
            </span>
            <span className="mono">{v.pic != null ? nombre(v.pic, v.pic < 10 ? 1 : 0) : '—'}</span>
          </div>
        ))}
      </div>
      {e && (
        <p className="st-note st-versions-verdict">
          <span className={`tj-etat ${e.verdict === 'mieux' ? 'ton-ok' : e.verdict === 'pire' ? 'ton-erreur' : ''}`}>
            <span className="point" />
            {e.verdict === 'mieux' ? t('Mieux') : e.verdict === 'pire' ? t('Moins bien') : e.verdict === 'pareil' ? t('Pareil') : t('Pas assez de données')}
          </span>
          {t('v{n} contre v{p}', { n: e.derniere.version, p: e.precedente.version })}
          {e.fps != null && ` · ${t('images/s {x}', { x: pcFps(e.fps) })}`}
          {e.plantages != null && ` · ${t('plantages {a} → {b}', { a: plantages(e.precedente.plantages ?? 0), b: plantages(e.derniere.plantages ?? 0) })}`}
        </p>
      )}
      <p className="st-note">{t('Place de départ, 28 derniers jours. Chaque nouvelle version est aussi marquée sur les courbes (premier jour où des joueurs l’ont lancée).')}</p>
    </>
  );
}

function Entonnoir({ e, projet }: { e: EntonnoirStat; projet: string }) {
  const f = plusGrosseFuite(e);
  const depart = e.etapes[0]?.joueurs || 1;
  return (
    <div className="st-entonnoir">
      <div className="st-entonnoir-tete">
        <b>{e.nom}</b>
        {f && <span className="gris">{t('{p} vont jusqu’au bout', { p: pct(f.finissent, 0) })}</span>}
      </div>
      <ul className="st-barres etapes">
        {e.etapes.map((x, i) => {
          const fuite = f && i + 1 === f.rang && f.perte >= 0.2;
          return (
            <li key={x.etape} className={fuite ? 'fuite' : undefined}>
              <span className="nom" title={x.nom}>
                {i + 1}. {x.nom}
              </span>
              <span className="barre">
                <span style={{ width: `${Math.max(1.5, (x.joueurs / depart) * 100)}%` }} />
              </span>
              <span className="v">{nombre(x.joueurs)}</span>
              {fuite && <span className="info orange">{t('−{p} des joueurs à cette étape', { p: pct(f.perte, 0) })}</span>}
            </li>
          );
        })}
      </ul>
      {f && f.perte >= 0.2 && (
        <BoutonConfier
          chatgpt
          projet={projet}
          className="bouton st-entonnoir-bouton"
          onConfier={(dest) =>
            demanderAgent(projet, t(DEMANDE_FUITE, { f: e.nom, e: f.a, p: pct(f.perte, 0), a: nombre(f.avant), b: nombre(f.apres) }), dest)
          }
        >
          <IEtincelle width={13} height={13} /> {t('Corriger cette étape avec l’agent')}
        </BoutonConfier>
      )}
    </div>
  );
}

const NOMS_TRANSACTIONS: Record<string, string> = {
  Gameplay: 'Jeu',
  Shop: 'Boutique',
  IAP: 'Achat en Robux',
  TimedReward: 'Récompense dans le temps',
  Onboarding: 'Premiers pas',
  ContextualPurchase: 'Achat sur le moment',
};
const nomTransaction = (n: string) => (NOMS_TRANSACTIONS[n] ? t(NOMS_TRANSACTIONS[n]) : n);

/** Entonnoirs, économie et événements perso envoyés par le jeu avec AnalyticsService. */
function DansLeJeu({ st, projet }: { st: StatsJeu; projet: string }) {
  const entonnoirs = st.entonnoirs ?? [];
  const economie = st.economie ?? [];
  const evenements = st.evenements ?? [];
  const jamaisLu = st.entonnoirs === undefined && st.economie === undefined && st.evenements === undefined;
  if (jamaisLu || (!entonnoirs.length && !economie.length && !evenements.length))
    return (
      <section className="st-bloc st-suivi">
        <h3>{t('Dans le jeu')}</h3>
        <div className="st-suivi-corps">
          <p className="st-vide">
            {jamaisLu
              ? t('Actualise pour lire ce que ton jeu envoie (entonnoirs, économie, événements).')
              : t(
                  'Ton jeu n’envoie encore rien à Roblox. Avec AnalyticsService, il peut dire où les joueurs abandonnent (entonnoir), ce qu’ils gagnent et achètent (économie) et ce qu’ils font (événements). C’est ce que les gros studios regardent en premier.',
                )}
          </p>
          {!jamaisLu && (
            <BoutonConfier chatgpt projet={projet} className="bouton principal" onConfier={(dest) => demanderAgent(projet, t(DEMANDE_SUIVI), dest)}>
              <IEtincelle width={14} height={14} /> {t('Poser le suivi avec l’agent')}
            </BoutonConfier>
          )}
        </div>
      </section>
    );
  const manque = (texte: string) => <p className="st-vide">{texte}</p>;
  return (
    <>
      <div className="st-deux">
        <section className="st-bloc">
          <h3>{t('Où les joueurs abandonnent')}</h3>
          {entonnoirs.length
            ? entonnoirs.map((e) => <Entonnoir key={e.nom} e={e} projet={projet} />)
            : manque(t('Pas d’entonnoir : demande à l’agent de mesurer les premiers pas (LogOnboardingFunnelStepEvent).'))}
        </section>
        <section className="st-bloc">
          <h3>{t('Économie')}</h3>
          {economie.length
            ? economie.map((m) => {
                const tout = m.gagne + m.depense || 1;
                const sources = m.raisons.filter((x) => x.flux === 'Source').slice(0, 3);
                const puits = m.raisons.filter((x) => x.flux === 'Sink').slice(0, 3);
                return (
                  <div key={m.nom} className="st-monnaie">
                    <div className="st-entonnoir-tete">
                      <b>{m.nom}</b>
                      {m.gagne > 0 && <span className="gris">{t('{p} de ce qui est gagné est dépensé', { p: pct(m.depense / m.gagne, 0) })}</span>}
                    </div>
                    <div className="st-flux">
                      <span className="barre">
                        <span className="gagne" style={{ width: `${(m.gagne / tout) * 100}%` }} />
                        <span className="depense" style={{ width: `${(m.depense / tout) * 100}%` }} />
                      </span>
                      <span className="mono">
                        <span className="st-cle" /> {t('gagné {n}', { n: nombre(m.gagne) })}
                      </span>
                      <span className="mono">
                        <span className="st-cle seconde" /> {t('dépensé {n}', { n: nombre(m.depense) })}
                      </span>
                    </div>
                    {(sources.length > 0 || puits.length > 0) && (
                      <p className="st-note">
                        {sources.length > 0 && t('Gagné par : {l}', { l: sources.map((x) => `${nomTransaction(x.nom)} ${nombre(x.v)}`).join(', ') })}
                        {sources.length > 0 && puits.length > 0 && ' · '}
                        {puits.length > 0 && t('Dépensé pour : {l}', { l: puits.map((x) => `${nomTransaction(x.nom)} ${nombre(x.v)}`).join(', ') })}
                      </p>
                    )}
                    {m.achats.length > 0 && (
                      <>
                        <div className="st-sous-titre">{t('Ce qu’ils achètent')}</div>
                        <Repartition lignes={m.achats.slice(0, 5).map((x) => ({ nom: x.nom, part: m.depense ? x.v / m.depense : 0 }))} />
                      </>
                    )}
                  </div>
                );
              })
            : manque(t('Pas d’économie suivie : demande à l’agent de noter la monnaie gagnée et dépensée (LogEconomyEvent).'))}
        </section>
      </div>
      <section className="st-bloc">
        <h3>{t('Événements perso')}</h3>
        {evenements.length ? (
          <div className="st-versions evenements">
            <div className="st-versions-ligne tete">
              <span>{t('Événement')}</span>
              <span>{t('Fois')}</span>
              <span>{t('Joueurs')}</span>
              <span>{t('Valeurs les plus fréquentes')}</span>
            </div>
            {evenements.map((e) => (
              <div key={e.nom} className="st-versions-ligne">
                <span className="mono fort">{e.nom}</span>
                <span className="mono">{nombre(e.fois)}</span>
                <span className="mono">{e.joueurs != null ? nombre(e.joueurs) : '—'}</span>
                <span className="gris">{e.champs.length ? e.champs.map((c) => `${c.nom} (${nombre(c.v)})`).join(', ') : '—'}</span>
              </div>
            ))}
          </div>
        ) : (
          manque(t('Aucun événement perso : l’agent peut en ajouter pour ce qui compte dans ton jeu (LogCustomEvent).'))
        )}
        <p className="st-note">{t('Envoyé par ton jeu avec AnalyticsService, 28 derniers jours (jeu publié seulement).')}</p>
      </section>
    </>
  );
}

const PERIODES = [7, 28, 90] as const;

type OngletStats = 'chiffres' | 'pubs' | 'annonces';
const CLE_ONGLET = 'lupo.stats.onglet';
function ongletGarde(): OngletStats {
  try {
    const o = localStorage.getItem(CLE_ONGLET);
    return o === 'annonces' || o === 'pubs' ? o : 'chiffres';
  } catch {
    return 'chiffres';
  }
}

export function Statistiques({ projet, onAller }: { projet: Projet; onAller: (a: Aller) => void }) {
  const [etat, setEtat] = useState<EtatStats | null>(null);
  const [progression, setProgression] = useState<string | null>(null);
  const [jours, setJours] = useState<(typeof PERIODES)[number]>(28);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOngletEtat] = useState<OngletStats>(() => prendreOngletStats(projet.chemin) ?? ongletGarde());
  const setOnglet = (o: OngletStats) => {
    setOngletEtat(o);
    try {
      localStorage.setItem(CLE_ONGLET, o);
    } catch {
      /* stockage indisponible */
    }
  };

  // Clic sur un rappel du calendrier alors que l'onglet est déjà ouvert.
  useEffect(() => {
    const f = (e: Event) => {
      if ((e as CustomEvent<{ projet: string }>).detail?.projet !== projet.chemin) return;
      const o = prendreOngletStats(projet.chemin);
      if (o) setOngletEtat(o);
    };
    window.addEventListener('lupo:stats', f);
    return () => window.removeEventListener('lupo:stats', f);
  }, [projet.chemin]);

  useEffect(() => {
    let vivant = true;
    void api
      .etatStats(projet.chemin)
      .then((e) => {
        if (!vivant) return;
        setEtat(e);
        if (!e.manque) return api.releverStats(projet.chemin).then((e2) => vivant && setEtat(e2));
      })
      .catch((e) => vivant && setErreur(messageErreur(e)));
    const fin = api.surProgressionStats((p, texte) => p === projet.chemin && setProgression(texte));
    return () => {
      vivant = false;
      fin();
    };
  }, [projet.chemin]);

  const actualiser = () => {
    setErreur(null);
    void api
      .releverStats(projet.chemin, true)
      .then(setEtat)
      .catch((e) => setErreur(messageErreur(e)));
  };

  const st = etat?.stats ?? null;
  const r: ResumeStats | null = useMemo(() => (st ? resumer(st, jours) : null), [st, jours]);
  const enCours = progression ?? etat?.enCours ?? null;

  // Annonces monté au 1er passage puis gardé (caché sous « Chiffres »).
  const [annoncesVues, setAnnoncesVues] = useState(onglet === 'annonces');
  if (onglet === 'annonces' && !annoncesVues) setAnnoncesVues(true);
  const [pubsVues, setPubsVues] = useState(onglet === 'pubs');
  if (onglet === 'pubs' && !pubsVues) setPubsVues(true);

  const tete = (
    <div className="st-tete">
      <div className="st-nom">
        <h1>
          <IStats width={22} height={22} /> {t('Statistiques')}
        </h1>
        <p>
          {etat?.jeu?.nom ?? projet.nom}
          {st && ` · ${t('relevées {quand}', { quand: ilYA(st.date) })} · ${t('jusqu’au {d}', { d: dateCourte(finDesDonnees(st)) })}`}
        </p>
      </div>
      <div className="rg-segments st-onglets" role="tablist">
        <button role="tab" aria-selected={onglet === 'chiffres'} className={onglet === 'chiffres' ? 'actif' : ''} onClick={() => setOnglet('chiffres')}>
          {t('Chiffres')}
        </button>
        <button role="tab" aria-selected={onglet === 'pubs'} className={onglet === 'pubs' ? 'actif' : ''} onClick={() => setOnglet('pubs')} title={t('Pubs sponsorisées et miniatures')}>
          {t('Pubs')}
        </button>
        <button role="tab" aria-selected={onglet === 'annonces'} className={onglet === 'annonces' ? 'actif' : ''} onClick={() => setOnglet('annonces')}>
          {t('Annonces')}
        </button>
      </div>
      {/* Invisibles (mais gardent leur place) sous « Annonces » : le sélecteur Chiffres / Annonces ne bouge pas. */}
      <div className={`st-reste ${onglet === 'chiffres' ? '' : 'cache'}`} aria-hidden={onglet !== 'chiffres'}>
        {st && (
          <div className="rg-segments st-periodes">
            {PERIODES.map((p) => (
              <button key={p} className={p === jours ? 'actif' : ''} onClick={() => setJours(p)}>
                {t('{n} j', { n: p })}
              </button>
            ))}
          </div>
        )}
        {etat && !etat.manque && (
          <button className="bouton st-actualiser" onClick={actualiser} disabled={!!enCours} title={t('Relire les chiffres chez Roblox')}>
            <ISync width={14} height={14} className={enCours ? 'tourne' : undefined} />
            {enCours ? t('Relevé… {p}', { p: enCours }) : t('Actualiser')}
          </button>
        )}
        {st && (
          <BoutonConfier chatgpt projet={projet.chemin} className="bouton principal st-agent" onConfier={(dest) => demanderAgent(projet.chemin, t(DEMANDE_DIAGNOSTIC), dest)}>
            <IEtincelle width={14} height={14} /> {t('Diagnostic par l’agent')}
          </BoutonConfier>
        )}
      </div>
    </div>
  );

  let corps: ReactNode;
  if (onglet !== 'chiffres') corps = null; // Pubs / Annonces : gardés montés plus bas (pas de « Chargement… » ni de saut à chaque passage)
  else if (!etat) corps = erreur ? <p className="st-vide erreur">{erreur}</p> : <p className="st-vide">{t('Chargement…')}</p>;
  else if (etat.manque === 'jeu')
    corps = (
      <div className="st-manque">
        <IGlobe width={28} height={28} />
        <h2>{t('Relie ce projet à son jeu Roblox')}</h2>
        <p>{t('Lupo lit les chiffres de ton jeu publié chez Roblox (joueurs, retour des joueurs, durée des parties, achats).')}</p>
        <button className="bouton principal" onClick={() => onAller({ compagnon: 'roblox' })}>
          {t('Panneau Roblox')}
        </button>
      </div>
    );
  else if (etat.manque === 'cle' && !st)
    corps = (
      <div className="st-manque">
        <IGlobe width={28} height={28} />
        <h2>{t('Il faut ta clé Roblox')}</h2>
        <p>{t('Réglages → Services → active « Roblox Open Cloud » et colle ta clé API (avec la permission « universe.analytics » en lecture).')}</p>
      </div>
    );
  else if (etat.manque === 'permission' && !st)
    corps = (
      <div className="st-manque">
        <IGlobe width={28} height={28} />
        <h2>{t('Ta clé Roblox ne peut pas lire les statistiques')}</h2>
        <p>{t('Sur create.roblox.com → Clés API → ta clé : ajoute « universe.analytics » (lecture) et choisis ton jeu (ou tous), enregistre, puis Actualiser.')}</p>
        <a className="bouton" href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noreferrer">
          <IExterne width={14} height={14} /> {t('Ouvrir mes clés API')}
        </a>
      </div>
    );
  else if (!st || !r)
    corps = enCours ? (
      <p className="st-vide">{t('Lecture des chiffres chez Roblox… {p}', { p: enCours })}</p>
    ) : (
      <p className="st-vide erreur">{etat.erreur ?? t('Pas de chiffres pour l’instant.')}</p>
    );
  else {
    const pb = texteProbleme(premierProbleme(st, r));
    const s = (c: keyof StatsJeu['series']) => entre(st.series[c], r.debut, r.fin);
    const nouveauxParJour = new Map((st.series.nouveaux ?? []).map((p) => [p.t, p.v]));
    const sources = st.sources.reduce((a, x) => a + x.v, 0);
    const refus = Object.keys(st.indisponibles);
    corps = (
      <>
        {etat.erreur && <p className="st-bandeau">{t('Dernier relevé impossible : {e}', { e: etat.erreur })}</p>}
        <div className={`st-probleme ${ton(pb.couleur)}`}>
          <div className="st-probleme-texte">
            <span className="st-surtitre">{pb.couleur === 'vert' ? t('Bilan') : t('À corriger en premier')}</span>
            <b>{pb.titre}</b>
            <span>{pb.detail}</span>
          </div>
          {pb.couleur !== 'gris' && pb.couleur !== 'vert' && (
            <BoutonConfier chatgpt projet={projet.chemin} onConfier={(dest) => demanderAgent(projet.chemin, t(DEMANDE_CORRECTION, { titre: pb.titre, detail: pb.detail }), dest)}>
              <IEtincelle width={14} height={14} /> {t('Corriger avec l’agent')}
            </BoutonConfier>
          )}
        </div>

        <div className="st-tuiles">
          <Tuile
            titre={t('Joueurs par jour')}
            valeur={r.actifs != null ? nombre(r.actifs, r.actifs < 10 ? 1 : 0) : '—'}
            detail={
              <span>
                {t('{n} nouveaux · {r} revenants', { n: nombre(r.nouveaux), r: nombre(r.revenants) })}
                {r.partNouveaux != null && r.partNouveaux > 0.5 && <span className="orange"> · {t('presque personne ne revient')}</span>}
              </span>
            }
          />
          {tuileRetention(t('Retour J1'), 'j1', r.j1)}
          {tuileRetention(t('Retour J7'), 'j7', r.j7)}
          <Tuile
            titre={t('Partie moyenne')}
            valeur={r.session != null ? minutes(r.session) : '—'}
            couleur={r.session != null ? couleurDe('session', r.session) : undefined}
            aide={t('Moyenne donnée par Roblox (la médiane est plus basse). Repères : 0 à 6 min fragile, 7 à 18 min moyen, 19 min et plus comme les gros succès.')}
            detail={r.tempsParJoueur != null ? t('{m} de jeu par joueur et par jour', { m: minutes(r.tempsParJoueur) }) : undefined}
          />
          <Tuile
            titre={t('Découverte')}
            valeur={r.impressions ? pct(r.clics / r.impressions) : '—'}
            aide={t('Joueurs qui ont vu le jeu (accueil, recherche, pubs) → qui ont cliqué → qui ont joué.')}
            detail={
              r.impressions ? t('{v} vus → {c} clics → {p} parties', { v: nombre(r.impressions), c: nombre(r.clics), p: nombre(r.parties) }) : t('Pas de chiffres')
            }
          />
          <Tuile
            titre={t('Robux')}
            valeur={nombre(r.robux)}
            aide={t('Robux gagnés par le jeu sur la période, et joueurs qui ont payé (additionnés jour par jour).')}
            detail={t('{n} paiements de joueurs', { n: nombre(r.payeurs) })}
          />
          <Tuile
            titre={t('Robux par mois')}
            valeur={r.robux > 0 ? nombre((r.robux / r.jours) * 30) : '—'}
            aide={t('Robux gagnés en moyenne sur 30 jours, calculés d’après la période choisie (7, 28 ou 90 jours).')}
            detail={t('moyenne sur {n} jours', { n: r.jours })}
          />
          <Tuile
            titre={t('Par joueur payant')}
            valeur={r.payeurs > 0 ? nombre(r.robux / r.payeurs, r.robux / r.payeurs < 10 ? 1 : 0) : '—'}
            aide={t('Comme « Average revenue per paying user » chez Roblox : Robux gagnés divisés par le nombre de joueurs payants (additionnés jour par jour, un joueur qui paie 2 jours compte 2 fois).')}
            detail={t('{n} paiements de joueurs', { n: nombre(r.payeurs) })}
          />
        </div>

        <ErreursJoueurs projet={projet.chemin} />

        <section className="st-bloc">
          <h3>{t('Joueurs par jour')}</h3>
          <Courbe
            series={[
              { nom: t('Joueurs actifs'), pts: s('actifs'), classe: 'principale', aire: true },
              { nom: t('Nouveaux'), pts: s('nouveaux'), classe: 'seconde' },
            ]}
            debut={r.debut}
            fin={r.fin}
            format={(v) => nombre(v, v < 10 && v > 0 ? 1 : 0)}
            reperes={etat.reperes}
          />
        </section>

        <section className="st-bloc">
          <h3>{t('Retour J1 par jour d’arrivée')}</h3>
          <Courbe
            series={[{ nom: t('Retour J1'), pts: s('j1').filter((p) => (nouveauxParJour.get(p.t) ?? 1) > 0), classe: 'principale' }]}
            debut={r.debut}
            fin={r.fin}
            format={(v) => pct(v, v > 0 && v < 0.1 ? 1 : 0)}
            reference={{ v: REPERES.j1.mediane, nom: t('moyenne des jeux {p}', { p: pct(REPERES.j1.mediane, 0) }) }}
            reperes={etat.reperes}
            detail={(j) => {
              const n = nouveauxParJour.get(j);
              return n != null ? t('{n} nouveaux joueurs ce jour-là', { n: nombre(n) }) : undefined;
            }}
          />
          {r.j1 && r.j1.n != null && r.j1.n < NOUVEAUX_MIN * 4 && (
            <p className="st-note">{t('Peu de nouveaux joueurs par jour : la courbe saute beaucoup, fie-toi plutôt à la moyenne de la période.')}</p>
          )}
        </section>

        <div className="st-deux">
          <section className="st-bloc">
            <h3>{t('Par plateforme')}</h3>
            {st.plateformes.length ? (
              <Repartition
                lignes={st.plateformes
                  .filter((p) => (p.part ?? 0) > 0.005)
                  .map((p) => ({
                    nom: nomPlateforme(p.nom),
                    part: p.part ?? 0,
                    info: [p.session != null ? minutes(p.session) : '', p.j1 != null ? `J1 ${pct(p.j1)}` : '', p.fps != null ? t('{n} img/s', { n: nombre(p.fps) }) : '']
                      .filter(Boolean)
                      .join(' · '),
                  }))}
              />
            ) : (
              <p className="st-vide">{t('Pas de chiffres')}</p>
            )}
            <p className="st-note">{t('28 derniers jours : part des joueurs, durée d’une partie, retour J1, images par seconde.')}</p>
          </section>
          <section className="st-bloc">
            <h3>{t('D’où viennent les joueurs')}</h3>
            {sources ? (
              <Repartition lignes={st.sources.slice(0, 6).map((x) => ({ nom: nomSource(x.nom), part: x.v / sources }))} />
            ) : (
              <p className="st-vide">{t('Pas de chiffres')}</p>
            )}
            {st.sources[0]?.nom === 'SponsoredAds' && <p className="st-note">{t('Les joueurs venus d’une pub ne comptent pas pour les recommandations de Roblox.')}</p>}
            {st.pays.length > 0 && (
              <p className="st-note">
                {t('Pays principaux : {p}', {
                  p: st.pays
                    .slice(0, 5)
                    .map((x) => nomPays(x.nom))
                    .join(', '),
                })}
              </p>
            )}
          </section>
        </div>

        <section className="st-bloc">
          <h3>{t('Par version du jeu')}</h3>
          <ParVersion st={st} />
        </section>

        <DansLeJeu st={st} projet={projet.chemin} />

        <section className="st-bloc">
          <h3>
            <IHistorique width={13} height={13} /> {t('Avant / après')}
          </h3>
          <AvantApresBloc st={st} reperes={etat.reperes} />
        </section>

        {refus.length > 0 && (
          <p className="st-note st-refus" title={Object.entries(st.indisponibles).map(([k, m]) => `${k} : ${m}`).join('\n')}>
            {t('{n} chiffres pas fournis par Roblox pour ce jeu (survole pour voir lesquels).', { n: refus.length })}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="statistiques">
      {tete}
      {corps}
      {pubsVues && (
        <div style={{ display: onglet === 'pubs' ? 'contents' : 'none' }}>
          <Pubs projet={projet} onAller={onAller} />
        </div>
      )}
      {annoncesVues && (
        <div style={{ display: onglet === 'annonces' ? 'contents' : 'none' }}>
          <Annonces projet={projet} onAller={onAller} />
        </div>
      )}
    </div>
  );
}
