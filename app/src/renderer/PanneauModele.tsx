import { useEffect, useMemo, useRef, useState } from 'react';
import type { DecalageModele, InfosModele, ReglagesModele } from '../shared/api';
import { reglagesModeleVides } from '../shared/api';
import type { ModeGizmo, Visionneuse } from './Apercu3D';
import { langueActuelle, t, tn } from './i18n';
import { IChevron, ICurseur, IDeplacer, IEchelle, ILecture, IPause, IRestaurer, ITourner } from './icones';

type Onglet = 'apparence' | 'animations' | 'positions' | 'infos';

/** Limites de Roblox vérifiées dans l'onglet Infos. */
const MAX_TRIANGLES_PIECE = 20_000; // par MeshPart
const LEGER_POUR_UN_JEU = 40_000; // conseil, pour tout le modèle
const MAX_COTE = 2048; // studs, taille max d'une pièce

const nombre = (n: number, d = 0) => n.toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });

const lireOnglet = (): Onglet => {
  try {
    const v = localStorage.getItem('lupo.modele.onglet');
    return v === 'animations' || v === 'positions' || v === 'infos' ? v : 'apparence';
  } catch {
    return 'apparence';
  }
};
const lireReplie = () => {
  try {
    return localStorage.getItem('lupo.modele.replie') === '1';
  } catch {
    return false;
  }
};
const ecrire = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* stockage indisponible */
  }
};

interface Props {
  vis: Visionneuse;
  chargement: number;
  reglages: ReglagesModele;
  changer: (f: (r: ReglagesModele) => ReglagesModele) => void;
  infosBlender: InfosModele | null;
}

/** Panneau du bas de l'aperçu 3D : Apparence, Animations, Positions, Infos (façon visionneuse de modèles). */
export function PanneauModele({ vis, chargement, reglages, changer, infosBlender }: Props) {
  const [onglet, setOnglet] = useState<Onglet>(lireOnglet);
  const [replie, setReplie] = useState(lireReplie);
  const donnees = useMemo(
    () => ({ pieces: vis.arbre(), materiaux: vis.listeMateriaux(), clips: vis.listeClips() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vis, chargement],
  );
  const [selection, setSelection] = useState<string | null>(null);

  // Le clic dans la vue choisit une pièce seulement quand l'onglet Positions est ouvert.
  useEffect(() => {
    vis.choixActif = !replie && onglet === 'positions';
    vis.surSelection = (nom) => setSelection(nom);
    vis.surDecalage = (nom, d) => changer((r) => avecDecalage(r, nom, d));
    if (!vis.choixActif) vis.choisir(null);
    else vis.choisir(selection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vis, onglet, replie, changer]);

  useEffect(() => {
    if (selection && !donnees.pieces.some((p) => p.nom === selection)) setSelection(null);
  }, [donnees, selection]);

  const choisirOnglet = (o: Onglet) => {
    setOnglet(o);
    ecrire('lupo.modele.onglet', o);
    if (replie) {
      setReplie(false);
      ecrire('lupo.modele.replie', '0');
    }
  };

  const ONGLETS: { id: Onglet; nom: string; compte?: number }[] = [
    { id: 'apparence', nom: t('Apparence') },
    { id: 'animations', nom: t('Animations'), compte: donnees.clips.length || undefined },
    { id: 'positions', nom: t('Positions'), compte: Object.keys(reglages.decalages ?? {}).length || undefined },
    { id: 'infos', nom: t('Infos') },
  ];

  return (
    <div className={`modele-panneau ${replie ? 'replie' : ''}`}>
      <div className="modele-panneau-tete">
        <div className="modele-onglets">
          {ONGLETS.map((o) => (
            <button key={o.id} className={!replie && onglet === o.id ? 'actif' : ''} onClick={() => choisirOnglet(o.id)}>
              {o.nom}
              {o.compte !== undefined && <span className="modele-compte">{o.compte}</span>}
            </button>
          ))}
        </div>
        <span className="pousse" />
        {!reglagesModeleVides(reglages) && (
          <button
            className="modele-remettre"
            title={t('Revenir au modèle d’origine (taille, couleurs, pièces, positions)')}
            onClick={() => changer(() => ({}))}
          >
            <IRestaurer width={13} height={13} /> {t('Tout remettre')}
          </button>
        )}
        <button
          className={`bouton-icone modele-replier ${replie ? 'ferme' : ''}`}
          title={replie ? t('Ouvrir le panneau') : t('Replier le panneau')}
          onClick={() => {
            setReplie(!replie);
            ecrire('lupo.modele.replie', replie ? '0' : '1');
          }}
        >
          <IChevron width={15} height={15} />
        </button>
      </div>
      {!replie && (
        <div className="modele-panneau-corps" key={onglet}>
          {onglet === 'apparence' && <OngletApparence pieces={donnees.pieces} materiaux={donnees.materiaux} reglages={reglages} changer={changer} />}
          {onglet === 'animations' && <OngletAnimations vis={vis} clips={donnees.clips} chargement={chargement} />}
          {onglet === 'positions' && (
            <OngletPositions
              vis={vis}
              pieces={donnees.pieces}
              reglages={reglages}
              changer={changer}
              selection={selection}
              choisir={(nom) => {
                setSelection(nom);
                vis.choisir(nom);
              }}
            />
          )}
          {onglet === 'infos' && <OngletInfos vis={vis} reglages={reglages} chargement={chargement} infosBlender={infosBlender} />}
        </div>
      )}
    </div>
  );
}

function avecDecalage(r: ReglagesModele, nom: string, d: DecalageModele | null): ReglagesModele {
  const decalages = { ...(r.decalages ?? {}) };
  if (d && Object.keys(d).length) decalages[nom] = d;
  else delete decalages[nom];
  return { ...r, decalages };
}

// ---------- Apparence ----------

function Curseur({
  valeur,
  min,
  max,
  pas,
  onChange,
  decimales = 2,
}: {
  valeur: number;
  min: number;
  max: number;
  pas: number;
  decimales?: number;
  onChange: (v: number) => void;
}) {
  const pc = ((valeur - min) / (max - min)) * 100;
  return (
    <div className="modele-curseur">
      <input
        type="range"
        min={min}
        max={max}
        step={pas}
        value={valeur}
        style={{ ['--pc' as string]: `${Math.max(0, Math.min(100, pc))}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="modele-valeur">{valeur.toFixed(decimales)}</span>
    </div>
  );
}

function ChoixCouleur({ valeur, onChange }: { valeur: string; onChange: (hex: string) => void }) {
  const [texte, setTexte] = useState(valeur.slice(1).toUpperCase());
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setTexte(valeur.slice(1).toUpperCase());
  }, [valeur, focus]);
  return (
    <label className="modele-couleur">
      <span className="modele-pastille" style={{ background: valeur }}>
        <input type="color" value={valeur} onChange={(e) => onChange(e.target.value.toLowerCase())} />
      </span>
      <input
        className="modele-hex"
        value={texte}
        maxLength={6}
        spellCheck={false}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9a-f]/gi, '').toUpperCase();
          setTexte(v);
          if (v.length === 6) onChange(`#${v.toLowerCase()}`);
        }}
      />
    </label>
  );
}

function Ligne({
  nom,
  aide,
  modifie,
  remettre,
  children,
}: {
  nom: string;
  aide?: string;
  modifie?: boolean;
  remettre?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={`modele-ligne ${modifie ? 'modifie' : ''}`}>
      <span className="modele-ligne-nom" title={aide ?? nom}>
        {nom}
      </span>
      {modifie && remettre && (
        <button className="modele-ligne-remettre" title={t('Remettre comme à l’origine')} onClick={remettre}>
          <IRestaurer width={12} height={12} />
        </button>
      )}
      <span className="pousse" />
      {children}
    </div>
  );
}

function OngletApparence({
  pieces,
  materiaux,
  reglages,
  changer,
}: {
  pieces: ReturnType<Visionneuse['arbre']>;
  materiaux: ReturnType<Visionneuse['listeMateriaux']>;
  reglages: ReglagesModele;
  changer: Props['changer'];
}) {
  // Interrupteurs : les pièces du premier niveau (ou du deuxième si tout est dans une seule pièce).
  const parties = useMemo(() => {
    const objets = pieces.filter((p) => !p.os);
    const premier = objets.filter((p) => p.profondeur === 0);
    const liste = premier.length === 1 ? objets.filter((p) => p.profondeur === 1) : premier;
    return liste.filter((p) => p.maillage || objets.some((x) => x.profondeur > p.profondeur)).slice(0, 16);
  }, [pieces]);
  const caches = new Set(reglages.caches ?? []);
  const taille = reglages.taille ?? 1;

  return (
    <div className="modele-grille">
      <Ligne nom={t('Taille')} aide={t('Échelle de tout le modèle')} modifie={taille !== 1} remettre={() => changer((r) => ({ ...r, taille: 1 }))}>
        <Curseur valeur={taille} min={0.1} max={4} pas={0.01} onChange={(v) => changer((r) => ({ ...r, taille: v }))} />
      </Ligne>
      {materiaux.map((m) => {
        const c = reglages.couleurs?.[m.nom];
        return (
          <Ligne
            key={`m:${m.nom}`}
            nom={m.nom}
            aide={m.texture ? t('Matériau « {nom} » : la couleur teinte sa texture', { nom: m.nom }) : t('Matériau « {nom} »', { nom: m.nom })}
            modifie={!!c}
            remettre={() =>
              changer((r) => {
                const couleurs = { ...(r.couleurs ?? {}) };
                delete couleurs[m.nom];
                return { ...r, couleurs };
              })
            }
          >
            <ChoixCouleur
              valeur={c ?? m.couleur}
              onChange={(hex) =>
                changer((r) => {
                  const couleurs = { ...(r.couleurs ?? {}) };
                  if (hex === m.couleur) delete couleurs[m.nom];
                  else couleurs[m.nom] = hex;
                  return { ...r, couleurs };
                })
              }
            />
          </Ligne>
        );
      })}
      {parties.length > 1 &&
        parties.map((p) => (
          <Ligne
            key={`p:${p.nom}`}
            nom={p.nom}
            aide={t('Afficher la pièce « {nom} » (masquée = pas envoyée sur Roblox)', { nom: p.nom })}
            modifie={caches.has(p.nom)}
          >
            <input
              type="checkbox"
              className="interrupteur"
              checked={!caches.has(p.nom)}
              onChange={(e) =>
                changer((r) => {
                  const s = new Set(r.caches ?? []);
                  if (e.target.checked) s.delete(p.nom);
                  else s.add(p.nom);
                  return { ...r, caches: [...s] };
                })
              }
            />
          </Ligne>
        ))}
      {!materiaux.length && parties.length <= 1 && (
        <p className="modele-vide">{t('Pas de matériau nommé ni de pièces séparées : seule la taille se règle.')}</p>
      )}
    </div>
  );
}

// ---------- Animations ----------

const VITESSES = [0.25, 0.5, 1, 2];

function pasRegle(duree: number): number {
  for (const p of [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60]) if (duree / p <= 8) return p;
  return 120;
}

function OngletAnimations({ vis, clips, chargement }: { vis: Visionneuse; clips: ReturnType<Visionneuse['listeClips']>; chargement: number }) {
  const [clip, setClip] = useState(() => vis.clip());
  const [lecture, setLecture] = useState(vis.anime);
  const [vitesse, setVitesse] = useState(() => {
    try {
      return Number(localStorage.getItem('lupo.modele.vitesse')) || 1;
    } catch {
      return 1;
    }
  });
  const tete = useRef<HTMLDivElement>(null);
  const temps = useRef<HTMLSpanElement>(null);
  const zone = useRef<HTMLDivElement>(null);

  useEffect(() => setClip(vis.clip()), [vis, chargement]);
  useEffect(() => vis.setVitesse(vitesse), [vis, vitesse]);

  const c = clips[clip];
  const duree = c?.duree || 1;

  // Tête de lecture et compteur suivis à chaque image, sans redessiner React.
  useEffect(() => {
    let raf = 0;
    const suivre = () => {
      raf = requestAnimationFrame(suivre);
      const tps = vis.temps() % duree;
      if (tete.current) tete.current.style.left = `${(tps / duree) * 100}%`;
      if (temps.current) temps.current.textContent = `${tps.toFixed(2)} / ${duree.toFixed(2)} s`;
    };
    suivre();
    return () => cancelAnimationFrame(raf);
  }, [vis, duree]);

  if (!clips.length)
    return <p className="modele-vide">{t('Ce modèle n’a pas d’animation. Les animations faites dans Blender (actions) ou par Meshy apparaissent ici.')}</p>;

  const allerA = (x: number) => {
    const r = zone.current?.getBoundingClientRect();
    if (!r) return;
    vis.setTemps(Math.max(0, Math.min(1, (x - r.left) / r.width)) * duree);
  };
  const glisser = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    allerA(e.clientX);
    const bouge = (ev: PointerEvent) => allerA(ev.clientX);
    const fin = () => {
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', fin);
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', fin);
  };

  const pas = pasRegle(duree);
  const graduations: number[] = [];
  for (let x = 0; x <= duree + 1e-6; x += pas / 2) graduations.push(Math.round(x * 1000) / 1000);
  const total = clips.reduce((s, x) => s + (x.duree || 1), 0);

  return (
    <div className="modele-anim">
      <div className="modele-anim-barre">
        <button
          className="modele-lecture"
          title={lecture ? t('Pause') : t('Lire')}
          onClick={() => {
            vis.anime = !lecture;
            setLecture(!lecture);
          }}
        >
          {lecture ? <IPause width={14} height={14} /> : <ILecture width={14} height={14} />}
        </button>
        <span className="modele-temps" ref={temps} />
        <span className="pousse" />
        <div className="modele-segments">
          {VITESSES.map((v) => (
            <button
              key={v}
              className={vitesse === v ? 'actif' : ''}
              onClick={() => {
                setVitesse(v);
                ecrire('lupo.modele.vitesse', String(v));
              }}
            >
              {v}×
            </button>
          ))}
        </div>
      </div>
      <div className="modele-chrono">
        <span className="modele-chrono-nom">{t('Clips')}</span>
        <div className="modele-clips">
          {clips.map((x, i) => (
            <button
              key={i}
              className={i === clip ? 'actif' : ''}
              style={{ flexGrow: (x.duree || 1) / total }}
              title={`${x.nom} · ${nombre(x.duree, 2)} s`}
              onClick={() => {
                vis.jouerClip(i);
                setClip(i);
              }}
            >
              {x.nom}
            </button>
          ))}
        </div>
        <span className="modele-chrono-nom">{t('secondes')}</span>
        <div className="modele-regle" onPointerDown={glisser}>
          {graduations.map((g) => {
            const grand = Math.abs(g / pas - Math.round(g / pas)) < 1e-6;
            return (
              <span key={g} className={`modele-trait ${grand ? 'grand' : ''}`} style={{ left: `${(g / duree) * 100}%` }}>
                {grand && <span>{nombre(g, pas < 1 ? (pas < 0.1 ? 2 : 1) : 0)}</span>}
              </span>
            );
          })}
        </div>
        <div className="modele-pistes-noms">
          {c?.pistes.map((p) => (
            <span key={p.nom} className="modele-chrono-nom" title={p.nom}>
              {p.nom}
            </span>
          ))}
        </div>
        <div className="modele-pistes" ref={zone} onPointerDown={glisser}>
          {c?.pistes.map((p) => (
            <div key={p.nom} className="modele-piste">
              {p.temps.map((tp) => (
                <button
                  key={tp}
                  className="modele-cle"
                  style={{ left: `${(tp / duree) * 100}%` }}
                  title={`${p.nom} · ${nombre(tp, 2)} s`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    vis.setTemps(tp);
                  }}
                />
              ))}
            </div>
          ))}
          <div className="modele-tete" ref={tete}>
            <span />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Positions ----------

const AXES = ['X', 'Y', 'Z'] as const;

function ChampAxe({ axe, valeur, decimales, pas, onChange }: { axe: number; valeur: number; decimales: number; pas: number; onChange: (v: number) => void }) {
  const [texte, setTexte] = useState('');
  const [focus, setFocus] = useState(false);
  const affiche = focus ? texte : String(Number(valeur.toFixed(decimales)));
  // Glisser sur la lettre change la valeur (comme dans Blender).
  const glisser = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = valeur;
    const bouge = (ev: PointerEvent) => onChange(Number((v0 + (ev.clientX - x0) * pas).toFixed(decimales)));
    const fin = () => {
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', fin);
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', fin);
  };
  return (
    <label className="modele-champ">
      <span className={`modele-axe axe-${AXES[axe].toLowerCase()}`} onPointerDown={glisser} title={t('Glisser pour changer')}>
        {AXES[axe]}
      </span>
      <input
        value={affiche}
        spellCheck={false}
        onFocus={(e) => {
          setTexte(String(Number(valeur.toFixed(decimales))));
          setFocus(true);
          requestAnimationFrame(() => e.target.select());
        }}
        onBlur={() => setFocus(false)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        onChange={(e) => {
          setTexte(e.target.value);
          const v = Number(e.target.value.replace(',', '.'));
          if (e.target.value.trim() !== '' && Number.isFinite(v)) onChange(v);
        }}
      />
    </label>
  );
}

function OngletPositions({
  vis,
  pieces,
  reglages,
  changer,
  selection,
  choisir,
}: {
  vis: Visionneuse;
  pieces: ReturnType<Visionneuse['arbre']>;
  reglages: ReglagesModele;
  changer: Props['changer'];
  selection: string | null;
  choisir: (nom: string | null) => void;
}) {
  const [mode, setMode] = useState<ModeGizmo>('choisir');
  useEffect(() => vis.setMode(mode), [vis, mode]);
  useEffect(() => () => vis.setMode('choisir'), [vis]);
  const liste = useRef<HTMLDivElement>(null);

  // La pièce choisie dans la vue est montrée dans la liste.
  useEffect(() => {
    if (!selection) return;
    liste.current?.querySelector<HTMLElement>(`[data-piece="${CSS.escape(selection)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selection]);

  const d = (selection && reglages.decalages?.[selection]) || {};
  const p = d.p ?? [0, 0, 0];
  const r = d.r ?? [0, 0, 0];
  const s = d.s ?? [1, 1, 1];
  const poser = (cle: 'p' | 'r' | 's', i: number, v: number) => {
    if (!selection) return;
    changer((rg) => {
      const avant = rg.decalages?.[selection] ?? {};
      const neutre = cle === 's' ? 1 : 0;
      const tri = [...(avant[cle] ?? [neutre, neutre, neutre])] as [number, number, number];
      tri[i] = v;
      const nouveau: DecalageModele = { ...avant, [cle]: tri };
      if (tri.every((x) => x === neutre)) delete nouveau[cle];
      return avecDecalage(rg, selection, nouveau);
    });
  };

  const OUTILS: { id: ModeGizmo; nom: string; icone: React.ReactNode }[] = [
    { id: 'choisir', nom: t('Choisir'), icone: <ICurseur width={15} height={15} /> },
    { id: 'deplacer', nom: t('Déplacer'), icone: <IDeplacer width={15} height={15} /> },
    { id: 'tourner', nom: t('Tourner'), icone: <ITourner width={15} height={15} /> },
    { id: 'echelle', nom: t('Échelle'), icone: <IEchelle width={15} height={15} /> },
  ];

  if (!pieces.length) return <p className="modele-vide">{t('Ce modèle est d’un seul bloc : pas de pièces à déplacer.')}</p>;

  return (
    <div className="modele-positions">
      <div className="modele-arbre">
        <span className="modele-titre">{t('Pièces')}</span>
        <div className="modele-arbre-liste" ref={liste}>
          {pieces.map((x) => (
            <button
              key={x.nom}
              data-piece={x.nom}
              className={`modele-noeud ${x.nom === selection ? 'actif' : ''} ${reglages.decalages?.[x.nom] ? 'decale' : ''} ${(reglages.caches ?? []).includes(x.nom) ? 'cache' : ''}`}
              style={{ paddingLeft: 8 + x.profondeur * 13 }}
              title={x.os ? t('Os « {nom} » : déplacé, il plie le personnage (devient sa nouvelle pose de repos dans Roblox)', { nom: x.nom }) : x.nom}
              onClick={() => choisir(x.nom === selection ? null : x.nom)}
            >
              <span className={`modele-point ${x.os ? 'os' : x.maillage ? 'plein' : ''}`} />
              {x.nom}
            </button>
          ))}
        </div>
      </div>
      <div className="modele-transfo">
        <div className="modele-transfo-tete">
          <div className="modele-outils">
            {OUTILS.map((o) => (
              <button key={o.id} className={mode === o.id ? 'actif' : ''} title={o.nom} onClick={() => setMode(o.id)}>
                {o.icone}
              </button>
            ))}
          </div>
          {selection && reglages.decalages?.[selection] && (
            <button className="modele-remettre" onClick={() => changer((rg) => avecDecalage(rg, selection, null))}>
              <IRestaurer width={13} height={13} /> {t('Remettre cette pièce')}
            </button>
          )}
        </div>
        {selection ? (
          <>
            <strong className="modele-piece-nom">{selection}</strong>
            <span className="modele-titre">{t('Position (studs)')}</span>
            <div className="modele-champs">
              {AXES.map((_, i) => (
                <ChampAxe key={i} axe={i} valeur={p[i]} decimales={3} pas={0.01} onChange={(v) => poser('p', i, v)} />
              ))}
            </div>
            <span className="modele-titre">{t('Rotation (°)')}</span>
            <div className="modele-champs">
              {AXES.map((_, i) => (
                <ChampAxe key={i} axe={i} valeur={r[i]} decimales={1} pas={0.5} onChange={(v) => poser('r', i, v)} />
              ))}
            </div>
            <span className="modele-titre">{t('Échelle')}</span>
            <div className="modele-champs">
              {AXES.map((_, i) => (
                <ChampAxe key={i} axe={i} valeur={s[i]} decimales={3} pas={0.005} onChange={(v) => poser('s', i, v)} />
              ))}
            </div>
          </>
        ) : (
          <p className="modele-vide">
            {t('Choisis une pièce dans la liste ou clique dessus dans la vue. Les valeurs sont des décalages par rapport au modèle d’origine.')}
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- Infos ----------

function OngletInfos({
  vis,
  reglages,
  chargement,
  infosBlender,
}: {
  vis: Visionneuse;
  reglages: ReglagesModele;
  chargement: number;
  infosBlender: InfosModele | null;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const m = useMemo(() => vis.mesures(), [vis, reglages, chargement]);
  if (!m) return null;
  const trop = m.parPiece.filter((p) => p.triangles > MAX_TRIANGLES_PIECE);
  const hauteur = m.taille[1];
  const auSol = Math.abs(m.bas) <= Math.max(hauteur * 0.02, 0.01);
  const plusGrand = Math.max(...m.taille);
  const badges: { texte: string; etat: 'ok' | 'attention' | 'erreur'; aide?: string }[] = [
    trop.length
      ? {
          texte: t('Trop de triangles pour Roblox'),
          etat: 'erreur',
          aide: trop.map((p) => `${p.nom} : ${nombre(p.triangles)} / ${nombre(MAX_TRIANGLES_PIECE)}`).join('\n'),
        }
      : {
          texte: t('Dans les limites de Roblox'),
          etat: 'ok',
          aide: t('Chaque pièce a moins de {n} triangles (limite d’un MeshPart).', { n: nombre(MAX_TRIANGLES_PIECE) }),
        },
    m.triangles <= LEGER_POUR_UN_JEU
      ? { texte: t('Assez léger pour un jeu'), etat: 'ok', aide: t('Moins de {n} triangles en tout.', { n: nombre(LEGER_POUR_UN_JEU) }) }
      : {
          texte: t('Lourd pour un jeu'),
          etat: 'attention',
          aide: t('Plus de {n} triangles en tout : à éviter s’il y en a beaucoup dans la place.', { n: nombre(LEGER_POUR_UN_JEU) }),
        },
    auSol
      ? { texte: t('Posé au sol'), etat: 'ok', aide: t('Le bas du modèle est à la hauteur 0.') }
      : m.bas > 0
        ? { texte: t('Flotte au-dessus du sol'), etat: 'attention', aide: t('Le bas du modèle est à {n} studs au-dessus de 0.', { n: nombre(m.bas, 2) }) }
        : { texte: t('Passe sous le sol'), etat: 'attention', aide: t('Le bas du modèle est à {n} studs sous 0.', { n: nombre(-m.bas, 2) }) },
  ];
  if (plusGrand > MAX_COTE) badges.push({ texte: t('Trop grand pour Roblox'), etat: 'erreur', aide: t('Un côté dépasse {n} studs.', { n: nombre(MAX_COTE) }) });
  else if (plusGrand > 0 && plusGrand < 0.2)
    badges.push({ texte: t('Très petit'), etat: 'attention', aide: t('Moins de 0,2 stud : vérifie l’échelle (1 unité Blender = 1 stud).') });

  const metres = m.taille.map((v) => nombre(v * 0.28, 2)).join(' × ');
  return (
    <div className="modele-infos">
      <div className="modele-cartes">
        <div
          className="modele-carte"
          title={
            trop.length
              ? undefined
              : m.parPiece
                  .slice(0, 8)
                  .map((p) => `${p.nom} : ${nombre(p.triangles)}`)
                  .join('\n')
          }
        >
          <strong>{nombre(m.triangles)}</strong>
          <span>{t('Triangles à l’export')}</span>
        </div>
        <div className="modele-carte large" title={t('Largeur × hauteur × profondeur. ≈ {m} m (1 stud = 0,28 m)', { m: metres })}>
          <strong>{m.taille.map((v) => nombre(v, 2)).join(' × ')}</strong>
          <span>{t('Taille en studs')}</span>
        </div>
        <div className="modele-carte">
          <strong>{nombre(m.pieces)}</strong>
          <span>{tn(m.pieces, 'Pièce', 'Pièces')}</span>
        </div>
        <div className="modele-carte">
          <strong>{nombre(m.materiaux)}</strong>
          <span>{tn(m.materiaux, 'Matériau', 'Matériaux')}</span>
        </div>
      </div>
      <div className="modele-badges">
        {badges.map((b) => (
          <span key={b.texte} className={`modele-badge ${b.etat}`} title={b.aide}>
            {b.texte}
          </span>
        ))}
        {infosBlender && infosBlender.animations > 0 && (
          <span className="modele-badge neutre">{tn(infosBlender.animations, '{n} animation', '{n} animations')}</span>
        )}
      </div>
    </div>
  );
}
