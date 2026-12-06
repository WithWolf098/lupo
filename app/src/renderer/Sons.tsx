// Section « Sons » d'un projet : les effets sonores du jeu (fichier listeSons.json), à écouter et régler sans lancer le jeu.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ActionSon, AssetProjet, EtatSons, FichierSons, Projet, SonCreatorStore, SonFreesound, UsageSon, VarianteSon } from '../shared/api';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { confierA, deposerDansSaisie, type Destination } from './demandesAgent';
import { useAssetsProjet } from './Assets';
import { Decoupeur, RechercheFreesound } from './Decoupeur';
import { t } from './i18n';
import { IBibli, IBoite, ICiseaux, ICopier, IGlobe, ICorbeille, ICrayon, IDossier, IBulle, ILecture, ILoupe, INuageEnvoi, IPlus, ISon, IStop, IX } from './icones';
import { arreter, chargerSon, jouerAction, jouerVariante, pics, position, useLecture } from './sonsAudio';

const SANS_CATEGORIE = 'Autres';
const num = (id: string) => id.replace(/^rbxassetid:\/\//, '');
const fmt = (x: number, d = 2) => x.toFixed(d).replace(/\.?0+$/, '').replace('.', ',') || '0';
const secondes = (x: number) =>
  x >= 60 ? `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}` : `${x < 10 ? x.toFixed(2) : x.toFixed(1)} s`.replace('.', ',');
const memeChemin = (a: string, b: string) => a.replace(/\//g, '\\').toLowerCase().endsWith(b.replace(/\//g, '\\').toLowerCase());

/** « MobHit » → « mob hit » (recherche pré-remplie dans le Creator Store). */
const motsDe = (nom: string) =>
  nom
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();

/** Dernière action touchée (choisie ou écoutée) de ce projet : l'onglet s'ouvre dessus au retour. */
const cleDerniere = (projet: string) => `lupo.sons.derniere:${projet}`;
function lireDerniere(projet: string): string | null {
  try {
    return localStorage.getItem(cleDerniere(projet));
  } catch {
    return null;
  }
}
function ecrireDerniere(projet: string, nom: string) {
  try {
    localStorage.setItem(cleDerniere(projet), nom);
  } catch {
    /* pas grave : l'onglet s'ouvrira sur la première action */
  }
}

function nomLibre(actions: Record<string, ActionSon>, base = 'NouveauSon'): string {
  if (!actions[base]) return base;
  for (let i = 2; ; i++) if (!actions[base + i]) return base + i;
}

// ---------- Section ----------

export function Sons({
  projet,
  onOuvrir,
  onMessage,
  onAller,
}: {
  projet: Projet;
  onOuvrir: (chemin: string, ligne?: number) => void;
  onMessage: (m: string) => void;
  onAller: () => void;
}) {
  const chemin = projet.chemin;
  const [etat, setEtat] = useState<EtatSons | null>(null);
  const [sons, setSons] = useState<FichierSons | null>(null);
  const [choisie, setChoisieEtat] = useState<string | null>(() => lireDerniere(chemin));
  const setChoisie = useCallback(
    (n: string | null) => {
      setChoisieEtat(n);
      if (n) ecrireDerniere(chemin, n);
    },
    [chemin],
  );
  const [recherche, setRecherche] = useState('');
  const [usages, setUsages] = useState<Record<string, UsageSon[]> | null>(null);
  const [ajout, setAjout] = useState(false);
  const [decoupe, setDecoupe] = useState(false);
  const sonsRef = useRef<FichierSons | null>(null);
  const attente = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dernier = useRef('');

  const charger = useCallback(async () => {
    try {
      const e = await api.etatSons(chemin);
      setEtat(e);
      if (e.sons) {
        const j = JSON.stringify(e.sons);
        if (j !== JSON.stringify(sonsRef.current)) {
          sonsRef.current = e.sons;
          setSons(e.sons);
        }
        dernier.current = j;
      }
    } catch (err) {
      onMessage(messageErreur(err));
    }
  }, [chemin, onMessage]);

  const enregistrer = useCallback(async () => {
    attente.current = null;
    const s = sonsRef.current;
    if (!s) return;
    const j = JSON.stringify(s);
    if (j === dernier.current) return;
    dernier.current = j;
    try {
      await api.ecrireSons(chemin, s);
    } catch (err) {
      onMessage(messageErreur(err));
    }
  }, [chemin, onMessage]);

  const changer = useCallback(
    (f: (s: FichierSons) => FichierSons) => {
      const s = sonsRef.current;
      if (!s) return;
      const n = f(s);
      sonsRef.current = n;
      setSons(n);
      if (attente.current) clearTimeout(attente.current);
      attente.current = setTimeout(() => void enregistrer(), 350);
    },
    [enregistrer],
  );

  const chargerUsages = useCallback(() => {
    const noms = Object.keys(sonsRef.current?.actions ?? {});
    void api
      .usagesSons(chemin, noms)
      .then(setUsages)
      .catch(() => setUsages({}));
  }, [chemin]);

  useEffect(() => {
    void charger();
    return () => {
      // Changement de section : rien de perdu.
      if (attente.current) {
        clearTimeout(attente.current);
        void enregistrer();
      }
      arreter();
    };
  }, [charger, enregistrer]);

  // Liste des noms → endroits du code (rechargé quand les noms ou le code changent).
  const cleNoms = Object.keys(sons?.actions ?? {}).join('|');
  useEffect(() => {
    const d = setTimeout(chargerUsages, 300);
    return () => clearTimeout(d);
  }, [cleNoms, chargerUsages]);

  useEffect(() => {
    let d: ReturnType<typeof setTimeout> | undefined;
    const base = chemin.toLowerCase();
    const fin = api.surFichiersChanges((chemins) => {
      const f = etat?.fichier;
      if (f && chemins.some((c) => memeChemin(c, f)) && !attente.current) void charger();
      if (chemins.some((c) => /\.(luau|lua|tsx?)$/i.test(c) && c.toLowerCase().startsWith(base))) {
        clearTimeout(d);
        d = setTimeout(chargerUsages, 800);
      }
    });
    return () => {
      fin();
      clearTimeout(d);
    };
  }, [chemin, etat?.fichier, charger, chargerUsages]);

  const actions = sons?.actions ?? {};
  const noms = Object.keys(actions);
  const nomChoisi = choisie && actions[choisie] ? choisie : (noms[0] ?? null);

  const catDe = (a: ActionSon) => a.categorie || SANS_CATEGORIE;
  const catChoisie = nomChoisi ? catDe(actions[nomChoisi]) : null;
  const sonsDuGroupe = catChoisie ? Object.values(actions).filter((a) => catDe(a) === catChoisie).flatMap((a) => a.sons) : [];
  const groupe =
    catChoisie && sonsDuGroupe.length
      ? {
          nom: catChoisie === SANS_CATEGORIE ? t('Autres') : catChoisie,
          sons: sonsDuGroupe.length,
          /** Valeur de la barre : le volume commun, ou la moyenne quand les sons n'ont pas tous le même. */
          moyenne: sonsDuGroupe.reduce((x, s) => x + s.volume, 0) / sonsDuGroupe.length,
          identiques: sonsDuGroupe.every((s) => s.volume === sonsDuGroupe[0].volume),
          /** Tous les sons de la catégorie prennent exactement ce volume. */
          onVolume: (cible: number) => {
            const cat = catChoisie;
            changer((s) => ({
              ...s,
              actions: Object.fromEntries(Object.entries(s.actions).map(([n, a]) => [n, catDe(a) === cat ? { ...a, sons: a.sons.map((v) => ({ ...v, volume: cible })) } : a])),
            }));
          },
        }
      : null;

  function confierAgent(texte: string, dest: Destination) {
    confierA(chemin, texte, dest);
    onAller();
  }

  async function preparer() {
    try {
      const e = await api.preparerSons(chemin);
      setEtat(e);
      sonsRef.current = e.sons;
      setSons(e.sons);
      dernier.current = JSON.stringify(e.sons);
    } catch (err) {
      onMessage(messageErreur(err));
    }
  }

  if (!etat) return <div className="sons-vide">{t('Chargement…')}</div>;
  if (etat.erreur) return <div className="sons-vide erreur">{etat.erreur}</div>;
  if (!etat.existe || !sons)
    return (
      <SonsAPreparer
        projet={chemin}
        etat={etat}
        onPreparer={() => void preparer()}
        onConfier={(texte, dest) => (etat.typescript ? void preparer().then(() => confierAgent(texte, dest)) : confierAgent(texte, dest))}
      />
    );

  function nouvelleAction() {
    const n = nomLibre(actions);
    changer((s) => ({ ...s, actions: { ...s.actions, [n]: { sons: [] } } }));
    setChoisie(n);
  }

  return (
    <div className="sons">
      <ListeActions
        actions={actions}
        choisie={nomChoisi}
        recherche={recherche}
        usages={usages}
        onRecherche={setRecherche}
        onChoisir={setChoisie}
        onNouvelle={nouvelleAction}
        onDecouper={() => setDecoupe(true)}
      />
      {nomChoisi ? (
        <DetailAction
          key={nomChoisi}
          nom={nomChoisi}
          action={actions[nomChoisi]}
          categories={[...new Set(noms.map((n) => actions[n].categorie).filter((c): c is string => !!c))]}
          usages={usages?.[nomChoisi] ?? null}
          groupe={groupe}
          projet={chemin}
          onOuvrir={onOuvrir}
          onMessage={onMessage}
          onChanger={(f) => changer((s) => ({ ...s, actions: { ...s.actions, [nomChoisi]: f(s.actions[nomChoisi]) } }))}
          onRenommer={(nouveau) => {
            const n = nouveau.trim().replace(/\s+/g, '');
            if (!n || n === nomChoisi) return true;
            if (actions[n]) {
              onMessage(t('Une action s’appelle déjà « {n} ».', { n }));
              return false;
            }
            changer((s) => ({ ...s, actions: Object.fromEntries(Object.entries(s.actions).map(([k, v]) => [k === nomChoisi ? n : k, v])) }));
            setChoisie(n);
            return true;
          }}
          onSupprimer={() => {
            changer((s) => {
              const a = { ...s.actions };
              delete a[nomChoisi];
              return { ...s, actions: a };
            });
            setChoisie(null);
          }}
          onAjouter={() => setAjout(true)}
        />
      ) : (
        <div className="sons-vide">
          <ISon width={40} height={40} />
          <strong>{t('Aucun son pour l’instant')}</strong>
          <p>{t('Crée une action (ex. « OuvrirMenu »), ajoute-lui un ou plusieurs sons, puis demande à un agent de la jouer au bon moment.')}</p>
          <button className="bouton principal" onClick={nouvelleAction}>
            <IPlus width={15} height={15} /> {t('Nouvelle action')}
          </button>
        </div>
      )}
      {decoupe && (
        <Decoupeur
          projet={chemin}
          sons={sons}
          action={nomChoisi}
          onAjouterAction={(v) =>
            nomChoisi && changer((s) => ({ ...s, actions: { ...s.actions, [nomChoisi]: { ...s.actions[nomChoisi], sons: [...s.actions[nomChoisi].sons, v] } } }))
          }
          onFermer={() => setDecoupe(false)}
          onMessage={onMessage}
        />
      )}
      {ajout && nomChoisi && (
        <FenetreAjout
          projet={chemin}
          action={nomChoisi}
          deja={actions[nomChoisi].sons.map((s) => s.id)}
          onAjouter={(v) => changer((s) => ({ ...s, actions: { ...s.actions, [nomChoisi]: { ...s.actions[nomChoisi], sons: [...s.actions[nomChoisi].sons, v] } } }))}
          onFermer={() => setAjout(false)}
          onMessage={onMessage}
        />
      )}
    </div>
  );
}

// ---------- Pas encore de fichier ----------

const FORMAT_POUR_AGENT =
  '{ "version": 1, "actions": { "Nom": { "description": "quand il joue", "categorie": "Menus…", "sons": [{ "id": "rbxassetid://…", "nom": "…", "volume": 0.5, "vitesse": 1, "debut"?: s, "fin"?: s, "chance"?: 1 }], "variation"?: 0.05, "limite"?: 10, "groupeLimite"?: "…" } } }';

function SonsAPreparer({ projet, etat, onPreparer, onConfier }: { projet: string; etat: EtatSons; onPreparer: () => void; onConfier: (texte: string, dest: Destination) => void }) {
  const fichier = etat.fichier ?? 'listeSons.json';
  const consigne = etat.typescript
    ? `Reprends tous les effets sonores du jeu dans le système de sons de Lupo : remplis ${fichier} (format : ${FORMAT_POUR_AGENT} ; une action par son, description courte de quand il joue, catégorie, volume / vitesse / variation / limite repris tels quels, plusieurs ids d'une même action = plusieurs sons tirés au hasard), puis remplace chaque lecture de son du code par jouerSon("Nom") de src/shared/sons.ts. Plus aucun id de son ailleurs dans le code. Le jeu doit sonner exactement pareil.`
    : `Reprends tous les effets sonores du jeu dans le système de sons de Lupo : crée ${etat.fichier ? etat.fichier : 'listeSons.json dans le dossier de ReplicatedStorage'} (format : ${FORMAT_POUR_AGENT} ; une action par son, description courte de quand il joue, catégorie, volume / vitesse / variation / limite repris tels quels, plusieurs ids d'une même action = plusieurs sons tirés au hasard), ajoute-le à default.project.json s'il le faut (ModuleScript « listeSons » dans ReplicatedStorage), puis fais lire ce fichier par le module de sons du jeu (garde ses fonctions et ses noms, gère aussi debut/fin = PlaybackRegion et chance = poids du tirage). Plus aucun id de son ailleurs dans le code. Le jeu doit sonner exactement pareil.`;
  return (
    <div className="sons-vide">
      <ISon width={40} height={40} />
      <strong>{t('Les sons de ce jeu ne sont pas encore dans Lupo')}</strong>
      {etat.sonsDansLeCode ? (
        <>
          <p>{t('Le jeu joue déjà des sons écrits dans son code. Un agent peut les ranger dans un fichier que Lupo sait lire : tu pourras ensuite tous les écouter et les régler ici.')}</p>
          <div className="sons-vide-actions">
            <BoutonConfier projet={projet} onConfier={(dest) => onConfier(consigne, dest)}>
              {t('Confier la reprise à un agent')}
            </BoutonConfier>
            {etat.typescript && (
              <button className="bouton" onClick={onPreparer}>
                {t('Partir de zéro')}
              </button>
            )}
          </div>
        </>
      ) : etat.typescript ? (
        <>
          <p>{t('Lupo va ajouter au jeu un fichier de sons et le petit module qui les joue. Les agents l’utiliseront pour chaque nouveau son.')}</p>
          <button className="bouton principal" onClick={onPreparer}>
            {t('Préparer les sons')}
          </button>
        </>
      ) : (
        <>
          <p>{t('Ce jeu n’est pas en TypeScript : un agent peut préparer le fichier de sons à la main.')}</p>
          <BoutonConfier projet={projet} onConfier={(dest) => onConfier(consigne, dest)}>
            {t('Confier à un agent')}
          </BoutonConfier>
        </>
      )}
    </div>
  );
}

// ---------- Liste des actions ----------

function ListeActions({
  actions,
  choisie,
  recherche,
  usages,
  onRecherche,
  onChoisir,
  onNouvelle,
  onDecouper,
}: {
  actions: Record<string, ActionSon>;
  choisie: string | null;
  recherche: string;
  usages: Record<string, UsageSon[]> | null;
  onRecherche: (r: string) => void;
  onChoisir: (n: string) => void;
  onNouvelle: () => void;
  onDecouper: () => void;
}) {
  const lecture = useLecture();
  const corps = useRef<HTMLDivElement>(null);
  // Au retour sur l'onglet, la liste défile jusqu'à la dernière action touchée.
  useEffect(() => {
    corps.current?.querySelector('.sons-ligne.choisie')?.scrollIntoView({ block: 'nearest' });
  }, [choisie]);
  const groupes = useMemo(() => {
    const r = recherche.trim().toLowerCase();
    const g = new Map<string, string[]>();
    for (const [n, a] of Object.entries(actions)) {
      if (r && !`${n} ${a.description ?? ''} ${a.categorie ?? ''}`.toLowerCase().includes(r)) continue;
      const c = a.categorie || SANS_CATEGORIE;
      g.set(c, [...(g.get(c) ?? []), n]);
    }
    return [...g.entries()].sort(([a], [b]) => (a === SANS_CATEGORIE ? 1 : b === SANS_CATEGORIE ? -1 : a.localeCompare(b, 'fr')));
  }, [actions, recherche]);
  const total = Object.keys(actions).length;

  return (
    <aside className="sons-liste">
      <div className="sons-liste-tete">
        <label className="sons-recherche">
          <ILoupe width={14} height={14} />
          <input value={recherche} onChange={(e) => onRecherche(e.target.value)} placeholder={t('Chercher parmi {n} actions…', { n: total })} />
        </label>
        <button className="bouton-icone sons-nouvelle" onClick={onDecouper} title={t('Découper un son (garder un morceau, le ranger dans la Bibliothèque)')}>
          <ICiseaux width={16} height={16} />
        </button>
        <button className="bouton-icone sons-nouvelle" onClick={onNouvelle} title={t('Nouvelle action')}>
          <IPlus width={16} height={16} />
        </button>
      </div>
      <div className="sons-liste-corps" ref={corps}>
        {groupes.map(([cat, noms]) => (
          <section key={cat}>
            <h4>{cat === SANS_CATEGORIE ? t('Autres') : cat}</h4>
            {noms.map((n) => {
              const a = actions[n];
              const joue = lecture?.cle.startsWith(n + '#');
              const nonUtilisee = usages && usages[n] && usages[n].length === 0;
              return (
                <div key={n} className={`sons-ligne ${n === choisie ? 'choisie' : ''}`} onClick={() => onChoisir(n)}>
                  <button
                    className={`sons-ligne-jouer ${joue ? 'joue' : ''}`}
                    disabled={!a.sons.length}
                    title={a.sons.length ? t('Écouter (un son au hasard, comme en jeu)') : t('Aucun son')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChoisir(n);
                      void jouerAction(n, a).catch(() => {});
                    }}
                  >
                    <ILecture width={12} height={12} />
                  </button>
                  <div className="sons-ligne-texte">
                    <span className="sons-ligne-nom">{n}</span>
                    {a.description && <span className="sons-ligne-desc">{a.description}</span>}
                  </div>
                  {nonUtilisee && <span className="sons-point-orange" title={t('Le code ne joue pas encore cette action')} />}
                  <span className="sons-ligne-nb" title={t('{n} sons', { n: a.sons.length })}>
                    {a.sons.length}
                  </span>
                </div>
              );
            })}
          </section>
        ))}
        {!groupes.length && <p className="aide sons-rien">{total ? t('Rien ne correspond.') : t('Aucune action.')}</p>}
      </div>
    </aside>
  );
}

// ---------- Détail d'une action ----------

function DetailAction({
  nom,
  action,
  categories,
  usages,
  groupe,
  projet,
  onOuvrir,
  onMessage,
  onChanger,
  onRenommer,
  onSupprimer,
  onAjouter,
}: {
  nom: string;
  action: ActionSon;
  categories: string[];
  usages: UsageSon[] | null;
  /** Volume moyen de la catégorie de l'action (null s'il n'y a aucun son). */
  groupe: { nom: string; sons: number; moyenne: number; identiques: boolean; onVolume: (v: number) => void } | null;
  projet: string;
  onOuvrir: (chemin: string, ligne?: number) => void;
  onMessage: (m: string) => void;
  onChanger: (f: (a: ActionSon) => ActionSon) => void;
  onRenommer: (n: string) => boolean;
  onSupprimer: () => void;
  onAjouter: () => void;
}) {
  const [nomEdite, setNomEdite] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const utilisee = !!usages?.length;
  const totalChances = action.sons.reduce((x, s) => x + Math.max(0, s.chance ?? 1), 0);

  return (
    <div className="sons-detail">
      <div className="sons-detail-col">
        <header className="sons-tete">
          <div className="sons-tete-texte">
            {nomEdite !== null ? (
              <input
                className="sons-nom-saisie"
                autoFocus
                value={nomEdite}
                onChange={(e) => setNomEdite(e.target.value)}
                onBlur={() => onRenommer(nomEdite) && setNomEdite(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setNomEdite(null);
                }}
              />
            ) : (
              <h2 className="sons-nom">
                {nom}
                <button
                  className="bouton-icone"
                  disabled={utilisee}
                  title={utilisee ? t('Le code joue ce nom : demande à un agent de le renommer partout') : t('Renommer')}
                  onClick={() => setNomEdite(nom)}
                >
                  <ICrayon width={14} height={14} />
                </button>
              </h2>
            )}
            <input
              className="sons-desc-saisie"
              value={action.description ?? ''}
              placeholder={t('Quand ce son joue-t-il ? (ex. « ouvrir un menu »)')}
              onChange={(e) => onChanger((a) => ({ ...a, description: e.target.value || undefined }))}
            />
          </div>
          <button className="bouton principal grand sons-ecouter" disabled={!action.sons.length} onClick={() => void jouerAction(nom, action).catch(() => {})}>
            <ILecture width={15} height={15} /> {t('Écouter')}
          </button>
        </header>

        <div className="sons-infos">
          <label className="sons-categorie">
            <span>{t('Catégorie')}</span>
            <input
              list="sons-categories"
              value={action.categorie ?? ''}
              placeholder={t('Autres')}
              onChange={(e) => onChanger((a) => ({ ...a, categorie: e.target.value || undefined }))}
            />
            <datalist id="sons-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <div className="sons-usages">
            <span>{t('Joué par')}</span>
            {usages === null ? (
              <span className="aide">…</span>
            ) : usages.length ? (
              usages.slice(0, 6).map((u) => (
                <button key={`${u.fichier}:${u.ligne}`} className="sons-usage" onClick={() => onOuvrir(u.fichier, u.ligne)} title={u.fichier}>
                  {u.fichier.slice(projet.length + 1).split(/[\\/]/).pop()}:{u.ligne}
                </button>
              ))
            ) : (
              <span className="sons-pas-joue">{t('pas encore dans le code')}</span>
            )}
            {usages && usages.length > 6 && <span className="aide">+{usages.length - 6}</span>}
          </div>
        </div>

        <section className="sons-bloc">
          <h3>{t('Comme en jeu')}</h3>
          <div className="sons-reglage">
            <span title={t('À chaque lecture, la hauteur change un peu au hasard : des sons répétés ne sonnent pas pareil.')}>{t('Variation au hasard')}</span>
            <Curseur
              valeur={action.variation ?? 0}
              min={0}
              max={0.3}
              pas={0.01}
              texte={(v) => (v ? `± ${Math.round(v * 100)} %` : t('aucune'))}
              echelle={100}
              unite="%"
              maxSaisie={100}
              onChange={(v) => onChanger((a) => ({ ...a, variation: v || undefined }))}
            />
          </div>
          <div className="sons-reglage">
            <span title={t('Pas plus de N fois par seconde : évite le vacarme quand l’action est spammée.')}>{t('Limite par seconde')}</span>
            <Curseur
              valeur={action.limite ?? 0}
              min={0}
              max={30}
              pas={1}
              maxSaisie={1000}
              texte={(v) => (v ? t('{n} max', { n: v }) : t('aucune'))}
              onChange={(v) => onChanger((a) => ({ ...a, limite: v || undefined }))}
            />
          </div>
          {groupe && (
            <div className="sons-reglage">
              <span
                title={t('Donne le même volume à tous les sons de la catégorie « {c} » d’un coup. Cliquer sur le chiffre pour taper la valeur voulue.', {
                  c: groupe.nom,
                })}
              >
                {t('Volume de la catégorie')}
              </span>
              <Curseur
                valeur={groupe.moyenne}
                min={0}
                max={3}
                pas={0.01}
                maxSaisie={10}
                texte={(v) => (groupe.identiques ? fmt(v) : t('varié'))}
                onChange={groupe.onVolume}
              />
              <span className="aide sons-groupe-info">{t('{n} sons · {c}', { n: groupe.sons, c: groupe.nom })}</span>
            </div>
          )}
        </section>

        <div className="sons-titre-variantes">
          <h3>
            {t('Sons')} <span className="sons-compteur">{action.sons.length}</span>
          </h3>
          {action.sons.length > 1 && <span className="aide">{t('un tiré au hasard à chaque fois')}</span>}
        </div>
        {action.sons.map((v, i) => (
          <CarteVariante
            key={`${v.id}-${i}`}
            cle={`${nom}#${i}`}
            projet={projet}
            onMessage={onMessage}
            v={v}
            plusieurs={action.sons.length > 1}
            pourcent={totalChances > 0 ? (Math.max(0, v.chance ?? 1) / totalChances) * 100 : 0}
            onChanger={(f) => onChanger((a) => ({ ...a, sons: a.sons.map((x, j) => (j === i ? f(x) : x)) }))}
            onRetirer={() => onChanger((a) => ({ ...a, sons: a.sons.filter((_, j) => j !== i) }))}
          />
        ))}
        <button className="sons-ajouter" onClick={onAjouter}>
          <IPlus width={16} height={16} /> {action.sons.length ? t('Ajouter un autre son') : t('Ajouter un son')}
        </button>

        <div className="sons-pied">
          {confirmer ? (
            <span className="sons-confirmer">
              {utilisee ? t('Le code joue encore « {n} » : il ne fera plus de bruit.', { n: nom }) : t('Supprimer « {n} » ?', { n: nom })}
              <button className="bouton" onClick={() => setConfirmer(false)}>
                {t('Annuler')}
              </button>
              <button className="bouton danger" onClick={onSupprimer}>
                {t('Supprimer')}
              </button>
            </span>
          ) : (
            <button className="bouton danger" onClick={() => setConfirmer(true)}>
              <ICorbeille width={14} height={14} /> {t('Supprimer l’action')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Un son d'une action ----------

function CarteVariante({
  cle,
  projet,
  onMessage,
  v,
  plusieurs,
  pourcent,
  onChanger,
  onRetirer,
}: {
  cle: string;
  projet: string;
  onMessage: (m: string) => void;
  v: VarianteSon;
  plusieurs: boolean;
  pourcent: number;
  onChanger: (f: (v: VarianteSon) => VarianteSon) => void;
  onRetirer: () => void;
}) {
  const lecture = useLecture();
  const joue = lecture?.cle === cle;
  const [tampon, setTampon] = useState<AudioBuffer | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    setErreur(null);
    chargerSon(v.id)
      .then((b) => vivant && setTampon(b))
      .catch((e) => vivant && setErreur(messageErreur(e)));
    return () => {
      vivant = false;
    };
  }, [v.id]);

  const duree = tampon?.duration ?? 0;
  const debut = Math.min(v.debut ?? 0, duree || Infinity);
  const fin = v.fin && v.fin > debut ? Math.min(v.fin, duree || v.fin) : duree;
  const joueeS = duree ? (fin - debut) / v.vitesse : 0;

  return (
    <div className={`sons-carte ${joue ? 'joue' : ''}`}>
      <div className="sons-carte-tete">
        <button
          className={`sons-jouer ${joue ? 'joue' : ''}`}
          disabled={!tampon}
          title={joue ? t('Arrêter') : t('Écouter ce son')}
          onClick={() => (joue ? arreter() : void jouerVariante(v, cle).catch((e) => setErreur(messageErreur(e))))}
        >
          {joue ? <IStop width={14} height={14} /> : <ILecture width={14} height={14} />}
        </button>
        <div className="sons-carte-nom">
          <input value={v.nom ?? ''} placeholder={t('Son {id}', { id: num(v.id) })} onChange={(e) => onChanger((x) => ({ ...x, nom: e.target.value || undefined }))} />
          <span className="sons-id">
            {num(v.id)}
            <button className="bouton-icone" title={t('Copier l’id')} onClick={() => void navigator.clipboard.writeText(v.id)}>
              <ICopier width={12} height={12} />
            </button>
            <BoutonConfier
              projet={projet}
              seulMenu
              className="bouton-icone"
              title={t('Mettre l’id dans la saisie d’un agent (sans envoyer)')}
              titreMenu={t('Mettre l’id dans la saisie de')}
              onConfier={(dest) => onMessage(t('Id mis dans la saisie de {nom} (pas envoyé).', { nom: deposerDansSaisie(projet, v.id, dest) }))}
            >
              <IBulle width={12} height={12} />
            </BoutonConfier>
          </span>
        </div>
        {plusieurs && (
          <span className="sons-chance" title={t('Chance de sortir à chaque lecture')}>
            {Math.round(pourcent)} %
          </span>
        )}
        <button className="bouton-icone sons-retirer" title={t('Retirer ce son')} onClick={onRetirer}>
          <IX width={14} height={14} />
        </button>
      </div>

      {erreur ? (
        <div className="sons-onde-erreur">{erreur}</div>
      ) : tampon ? (
        <Onde
          tampon={tampon}
          cle={cle}
          debut={debut}
          fin={fin}
          onEcouterDepuis={(s) => void jouerVariante(v, cle, { depart: s }).catch((e) => setErreur(messageErreur(e)))}
          onChange={(d, f) => onChanger((x) => ({ ...x, debut: d > 0.001 ? round(d) : undefined, fin: f < duree - 0.001 ? round(f) : undefined }))}
        />
      ) : (
        <div className="sons-onde-vide">
          <span className="tourne">✻</span> {t('Téléchargement du son…')}
        </div>
      )}

      <div className="sons-carte-reglages">
        <div className="sons-reglage">
          <span>{t('Volume')}</span>
          <Curseur valeur={v.volume} min={0} max={3} pas={0.01} maxSaisie={10} texte={(x) => fmt(x)} onChange={(x) => onChanger((y) => ({ ...y, volume: x }))} />
        </div>
        <div className="sons-reglage">
          <span title={t('Plus rapide = plus aigu, comme dans Roblox.')}>{t('Vitesse')}</span>
          <Curseur valeur={v.vitesse} min={0.25} max={3} pas={0.01} maxSaisie={10} texte={(x) => `× ${fmt(x)}`} onChange={(x) => onChanger((y) => ({ ...y, vitesse: x }))} />
        </div>
        {plusieurs && (
          <div className="sons-reglage">
            <span title={t('Poids du tirage : 2 sort deux fois plus souvent que 1.')}>{t('Chance')}</span>
            <Curseur valeur={v.chance ?? 1} min={0} max={10} pas={0.5} maxSaisie={100} texte={(x) => fmt(x, 1)} onChange={(x) => onChanger((y) => ({ ...y, chance: x === 1 ? undefined : x }))} />
          </div>
        )}
        <div className="sons-duree" title={t('Durée réellement jouée (morceau gardé ÷ vitesse)')}>
          {duree ? (
            <>
              <b>{secondes(joueeS)}</b> {t('sur {d}', { d: secondes(duree) })}
              {(v.debut || v.fin) && (
                <button className="sons-remettre" onClick={() => onChanger((x) => ({ ...x, debut: undefined, fin: undefined }))}>
                  {t('Son entier')}
                </button>
              )}
            </>
          ) : (
            '—'
          )}
        </div>
      </div>
    </div>
  );
}

const round = (x: number) => Math.round(x * 1000) / 1000;

// ---------- Onde + poignées début / fin ----------

function Onde({
  tampon,
  cle,
  debut,
  fin,
  onChange,
  onEcouterDepuis,
}: {
  tampon: AudioBuffer;
  cle: string;
  debut: number;
  fin: number;
  onChange: (debut: number, fin: number) => void;
  onEcouterDepuis: (secondes: number) => void;
}) {
  const boite = useRef<HTMLDivElement>(null);
  const toile = useRef<HTMLCanvasElement>(null);
  const tete = useRef<HTMLDivElement>(null);
  const [largeur, setLargeur] = useState(0);
  /** Survol : position (0 à 1) et temps affiché au-dessus de la souris. */
  const [survol, setSurvol] = useState<number | null>(null);
  const lecture = useLecture();
  const duree = tampon.duration;

  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargeur(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dessin de l'onde (une barre tous les 3 px).
  useEffect(() => {
    const c = toile.current;
    if (!c || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    const h = 64;
    c.width = largeur * dpr;
    c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, largeur, h);
    const n = Math.max(10, Math.floor(largeur / 3));
    const p = pics(tampon, n);
    const css = getComputedStyle(c);
    const accent = css.getPropertyValue('--accent').trim() || '#4cc97f';
    const eteint = css.getPropertyValue('--bord-fort').trim() || '#3a342d';
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * duree;
      const dedans = t0 >= debut && t0 <= fin;
      const hb = Math.max(2, p[i] * (h - 8));
      g.fillStyle = dedans ? accent : eteint;
      g.globalAlpha = dedans ? 0.9 : 0.6;
      g.fillRect(i * 3, (h - hb) / 2, 2, hb);
    }
  }, [tampon, largeur, debut, fin, duree]);

  // Tête de lecture (animation hors React).
  useEffect(() => {
    if (lecture?.cle !== cle) {
      if (tete.current) tete.current.style.opacity = '0';
      return;
    }
    let raf = 0;
    const tour = () => {
      const p = position(cle);
      if (tete.current && p !== null) {
        tete.current.style.opacity = '1';
        tete.current.style.left = `${(p / duree) * 100}%`;
      }
      raf = requestAnimationFrame(tour);
    };
    tour();
    return () => cancelAnimationFrame(raf);
  }, [lecture, cle, duree]);

  function attraper(quoi: 'debut' | 'fin', e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const el = boite.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const id = e.pointerId;
    const bouger = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * duree;
      if (quoi === 'debut') onChange(Math.min(x, fin - 0.02), fin);
      else onChange(debut, Math.max(x, debut + 0.02));
    };
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
  }

  // Clic sur l'onde : écouter depuis là (dans le morceau gardé). Glisser en gardant appuyé : la lecture suit.
  const fraction = (clientX: number) => {
    const r = boite.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  function sauter(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const id = e.pointerId;
    let dernier = 0;
    const aller = (clientX: number) => {
      const maintenant = performance.now();
      if (maintenant - dernier < 70) return;
      dernier = maintenant;
      onEcouterDepuis(fraction(clientX) * duree);
    };
    aller(e.clientX);
    const bouger = (ev: PointerEvent) => ev.pointerId === id && aller(ev.clientX);
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
  }

  const pc = (x: number) => `${(x / duree) * 100}%`;
  return (
    <div
      className="sons-onde"
      ref={boite}
      onPointerDown={sauter}
      onPointerMove={(e) => setSurvol(fraction(e.clientX))}
      onPointerLeave={() => setSurvol(null)}
    >
      <canvas ref={toile} style={{ width: '100%', height: 64 }} />
      {survol !== null && (
        <div className={`sons-onde-survol ${survol > 0.85 ? 'gauche' : ''}`} style={{ left: `${survol * 100}%` }}>
          <span>{secondes(Math.min(fin, Math.max(debut, survol * duree)))}</span>
        </div>
      )}
      <div className="sons-onde-cache" style={{ left: 0, width: pc(debut) }} />
      <div className="sons-onde-cache" style={{ left: pc(fin), right: 0 }} />
      <div className="sons-poignee" style={{ left: pc(debut) }} onPointerDown={(e) => attraper('debut', e)} title={t('Début : {s}', { s: secondes(debut) })}>
        <span />
      </div>
      <div className="sons-poignee fin" style={{ left: pc(fin) }} onPointerDown={(e) => attraper('fin', e)} title={t('Fin : {s}', { s: secondes(fin) })}>
        <span />
      </div>
      <div className="sons-tete-lecture" ref={tete} />
    </div>
  );
}

// ---------- Curseur ----------

/**
 * Curseur + valeur cliquable : un clic sur le chiffre ouvre une saisie pour taper une valeur précise
 * (Entrée / clic ailleurs = valider, Échap = annuler). `maxSaisie` : plus haut que le curseur si besoin ;
 * `echelle` : la valeur est affichée × échelle (ex. 100 pour des %) ; `onFin` : fin d'un geste (lâcher du curseur, valeur validée).
 */
function Curseur({
  valeur,
  min,
  max,
  pas,
  texte,
  onChange,
  maxSaisie = max,
  echelle = 1,
  unite,
  onFin,
}: {
  valeur: number;
  min: number;
  max: number;
  pas: number;
  texte: (v: number) => string;
  onChange: (v: number) => void;
  maxSaisie?: number;
  echelle?: number;
  unite?: string;
  onFin?: () => void;
}) {
  const [edite, setEdite] = useState<string | null>(null);
  /** Saisie déjà terminée (Entrée, Échap ou clic ailleurs) : le « blur » qui suit ne valide pas une 2e fois. */
  const close = useRef(true);
  const pc = ((Math.min(max, valeur) - min) / (max - min)) * 100;

  function valider() {
    if (close.current || edite === null) return;
    close.current = true;
    setEdite(null);
    const n = Number(edite.trim().replace(',', '.'));
    if (edite.trim() && Number.isFinite(n)) {
      const v = Math.min(maxSaisie, Math.max(min, n / echelle));
      onChange(pas >= 1 ? Math.round(v) : round(v));
    }
    onFin?.();
  }

  return (
    <div className="modele-curseur sons-curseur">
      <input
        type="range"
        min={min}
        max={max}
        step={pas}
        value={Math.min(max, valeur)}
        style={{ ['--pc' as string]: `${Math.max(0, Math.min(100, pc))}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onFin}
        onKeyUp={onFin}
      />
      {edite !== null ? (
        <span className="modele-valeur sons-valeur-saisie">
          <input
            autoFocus
            inputMode="decimal"
            value={edite}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setEdite(e.target.value)}
            onBlur={valider}
            onKeyDown={(e) => {
              if (e.key === 'Enter') valider();
              if (e.key === 'Escape') {
                close.current = true;
                setEdite(null);
              }
            }}
          />
          {unite && <i>{unite}</i>}
        </span>
      ) : (
        <button className="modele-valeur sons-valeur" title={t('Cliquer pour taper une valeur précise')} onClick={() => {
            close.current = false;
            setEdite(fmt(valeur * echelle));
          }}>
          {texte(valeur)}
        </button>
      )}
    </div>
  );
}

// ---------- Ajouter un son ----------

type OngletAjout = 'roblox' | 'freesound' | 'assets' | 'pc' | 'id';

function FenetreAjout({
  projet,
  action,
  deja,
  onAjouter,
  onFermer,
  onMessage,
}: {
  projet: string;
  action: string;
  deja: string[];
  onAjouter: (v: VarianteSon) => void;
  onFermer: () => void;
  onMessage: (m: string) => void;
}) {
  const [onglet, setOnglet] = useState<OngletAjout>('roblox');
  const [ajoutes, setAjoutes] = useState<string[]>([]);
  const estAjoute = (id: string) => deja.includes(id) || ajoutes.includes(id);
  const ajouter = (id: string, nom?: string) => {
    if (estAjoute(id)) return;
    onAjouter({ id, nom, volume: 0.5, vitesse: 1 });
    setAjoutes((a) => [...a, id]);
  };
  useEffect(() => () => arreter(), []);

  const onglets: { id: OngletAjout; nom: string; icone: ReactNode }[] = [
    { id: 'roblox', nom: t('Chercher sur Roblox'), icone: <ILoupe width={14} height={14} /> },
    { id: 'freesound', nom: 'Freesound', icone: <IGlobe width={14} height={14} /> },
    { id: 'assets', nom: t('Mes assets'), icone: <IBoite width={14} height={14} /> },
    { id: 'pc', nom: t('Fichier du PC'), icone: <IDossier width={14} height={14} /> },
    { id: 'id', nom: t('Coller un id'), icone: <ICopier width={14} height={14} /> },
  ];

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="modale sons-fenetre" role="dialog">
        <div className="sons-fenetre-tete">
          <strong>{t('Ajouter un son à « {n} »', { n: action })}</strong>
          {ajoutes.length > 0 && <span className="sons-ajoutes">{t('{n} ajouté(s)', { n: ajoutes.length })}</span>}
          <button className="bouton-icone" onClick={onFermer} title={t('Fermer')}>
            <IX width={16} height={16} />
          </button>
        </div>
        <div className="pilules-choix sons-onglets">
          {onglets.map((o) => (
            <button key={o.id} className={onglet === o.id ? 'actif' : ''} onClick={() => setOnglet(o.id)}>
              {o.icone} {o.nom}
            </button>
          ))}
        </div>
        <div className="sons-fenetre-corps">
          {onglet === 'roblox' && <AjoutRoblox action={action} estAjoute={estAjoute} onAjouter={ajouter} />}
          {onglet === 'assets' && <AjoutAssets projet={projet} estAjoute={estAjoute} onAjouter={ajouter} onMessage={onMessage} />}
          {onglet === 'pc' && <AjoutPc onAjouter={ajouter} onMessage={onMessage} />}
          {onglet === 'id' && <AjoutId estAjoute={estAjoute} onAjouter={ajouter} />}
          {onglet === 'freesound' && <AjoutFreesound action={action} onAjouter={ajouter} onMessage={onMessage} />}
        </div>
      </div>
    </div>
  );
}

/** Bouton ▶ / ■ d'un son pas encore ajouté. */
function Ecoute({ id }: { id: string }) {
  const lecture = useLecture();
  const cle = `apercu#${id}`;
  const joue = lecture?.cle === cle;
  const [etat, setEtat] = useState<'' | 'charge' | 'erreur'>('');
  const [erreur, setErreur] = useState('');
  return (
    <button
      className={`sons-jouer petit ${joue ? 'joue' : ''} ${etat === 'erreur' ? 'erreur' : ''}`}
      title={etat === 'erreur' ? erreur : joue ? t('Arrêter') : t('Écouter')}
      onClick={() => {
        if (joue) return arreter();
        setEtat('charge');
        jouerVariante({ id, volume: 0.5, vitesse: 1 }, cle)
          .then(() => setEtat(''))
          .catch((e) => {
            setEtat('erreur');
            setErreur(messageErreur(e));
          });
      }}
    >
      {etat === 'charge' ? <span className="tourne">✻</span> : joue ? <IStop width={12} height={12} /> : <ILecture width={12} height={12} />}
    </button>
  );
}

function BoutonAjouter({ fait, onClick, disabled, title, children }: { fait: boolean; onClick: () => void; disabled?: boolean; title?: string; children?: ReactNode }) {
  return (
    <button className={`bouton sons-bouton-ajout ${fait ? 'sons-fait' : ''}`} disabled={fait || disabled} title={title} onClick={onClick}>
      {fait ? `✓ ${t('Ajouté')}` : (children ?? (
        <>
          <IPlus width={13} height={13} /> {t('Ajouter')}
        </>
      ))}
    </button>
  );
}

function AjoutRoblox({ action, estAjoute, onAjouter }: { action: string; estAjoute: (id: string) => boolean; onAjouter: (id: string, nom?: string) => void }) {
  const [texte, setTexte] = useState(() => motsDe(action));
  const [res, setRes] = useState<SonCreatorStore[] | null>(null);
  const [suite, setSuite] = useState<string | undefined>();
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState('');
  const [filtre, setFiltre] = useState<'tout' | 'effets' | 'musiques'>('effets');

  const chercher = useCallback(async (q: string, page?: string) => {
    setCharge(true);
    setErreur('');
    try {
      const r = await api.chercherSonsRoblox(q, page);
      setRes((avant) => (page && avant ? [...avant, ...r.sons] : r.sons));
      setSuite(r.suite);
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setCharge(false);
    }
  }, []);

  useEffect(() => {
    void chercher(motsDe(action));
  }, [action, chercher]);

  const vus = (res ?? []).filter((s) => filtre === 'tout' || (filtre === 'musiques' ? s.genre === 'Music' : s.genre !== 'Music'));
  return (
    <>
      <form
        className="sons-chercher"
        onSubmit={(e) => {
          e.preventDefault();
          void chercher(texte);
        }}
      >
        <label className="sons-recherche grande">
          <ILoupe width={15} height={15} />
          <input autoFocus value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={t('ex. clic, pièce, explosion… (en anglais, c’est mieux)')} />
        </label>
        <button className="bouton principal" type="submit" disabled={charge}>
          {t('Chercher')}
        </button>
      </form>
      <div className="pilules-choix sons-filtres">
        {(
          [
            ['effets', t('Effets')],
            ['musiques', t('Musiques')],
            ['tout', t('Tout')],
          ] as const
        ).map(([id, nom]) => (
          <button key={id} className={filtre === id ? 'actif' : ''} onClick={() => setFiltre(id)}>
            {nom}
          </button>
        ))}
      </div>
      {erreur && <p className="sons-erreur">{erreur}</p>}
      <div className="sons-resultats">
        {vus.map((s) => (
          <div key={s.id} className="sons-resultat">
            <Ecoute id={s.id} />
            <div className="sons-resultat-texte">
              <span className="sons-resultat-titre">{s.titre}</span>
              <span className="aide">
                {[s.artiste, s.duree ? `${Math.max(1, Math.round(s.duree))} s` : null, s.genre === 'Music' ? t('Musique') : null].filter(Boolean).join(' · ')}
              </span>
            </div>
            <BoutonAjouter fait={estAjoute(s.id)} onClick={() => onAjouter(s.id, s.titre)} />
          </div>
        ))}
        {res && !vus.length && !charge && <p className="aide sons-rien">{t('Aucun son trouvé.')}</p>}
        {charge && (
          <p className="aide sons-rien">
            <span className="tourne">✻</span> {t('Recherche…')}
          </p>
        )}
        {suite && !charge && (
          <button className="bouton sons-plus" onClick={() => void chercher(texte, suite)}>
            {t('Voir plus')}
          </button>
        )}
      </div>
    </>
  );
}

function AjoutAssets({
  projet,
  estAjoute,
  onAjouter,
  onMessage,
}: {
  projet: string;
  estAjoute: (id: string) => boolean;
  onAjouter: (id: string, nom?: string) => void;
  onMessage: (m: string) => void;
}) {
  const assets = useAssetsProjet(projet);
  const [bibli, setBibli] = useState<{ id: string; nom: string; robloxId?: string }[] | null>(null);
  const [publie, setPublie] = useState<string | null>(null);
  useEffect(() => {
    void api
      .listeAssets()
      .then((l) => setBibli(l.filter((a) => a.type === 'son' || a.type === 'musique').map((a) => ({ id: a.id, nom: a.nom, robloxId: a.robloxId }))))
      .catch(() => setBibli([]));
  }, []);
  const sonsProjet = (assets ?? []).filter((a) => a.type === 'son' || a.type === 'musique');

  async function publierPuisAjouter(a: AssetProjet) {
    setPublie(a.id);
    try {
      const r = await api.publierAsset(projet, a.id);
      if (r.roblox?.id) onAjouter(`rbxassetid://${r.roblox.id}`, a.nom);
      else onMessage(r.erreurRoblox ?? t('Publication impossible (clé Roblox ?).'));
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setPublie(null);
    }
  }

  return (
    <div className="sons-resultats">
      <h4 className="sons-sous-titre">
        <IBoite width={13} height={13} /> {t('Assets du jeu')}
      </h4>
      {sonsProjet.map((a) => {
        const id = a.roblox?.id ? `rbxassetid://${a.roblox.id}` : null;
        const valide = a.courante > 0;
        return (
          <div key={a.id} className="sons-resultat">
            {id ? <Ecoute id={id} /> : <span className="sons-jouer petit vide" />}
            <div className="sons-resultat-texte">
              <span className="sons-resultat-titre">{a.nom}</span>
              <span className="aide">{id ? t('Sur Roblox') : valide ? t('Pas encore sur Roblox') : t('À valider d’abord (onglet Assets)')}</span>
            </div>
            {id ? (
              <BoutonAjouter fait={estAjoute(id)} onClick={() => onAjouter(id, a.nom)} />
            ) : (
              <BoutonAjouter fait={false} disabled={!valide || publie !== null} onClick={() => void publierPuisAjouter(a)}>
                {publie === a.id ? <span className="tourne">✻</span> : <INuageEnvoi width={14} height={14} />} {t('Publier et ajouter')}
              </BoutonAjouter>
            )}
          </div>
        );
      })}
      {assets && !sonsProjet.length && <p className="aide sons-rien">{t('Aucun son dans les assets du jeu (bouton Créer de l’onglet Assets → Bruitage).')}</p>}
      <h4 className="sons-sous-titre">
        <IBibli width={13} height={13} /> {t('Bibliothèque')}
      </h4>
      {(bibli ?? []).map((a) => {
        const id = a.robloxId ? `rbxassetid://${a.robloxId.replace(/\D/g, '')}` : null;
        return (
          <div key={a.id} className="sons-resultat">
            {id ? <Ecoute id={id} /> : <span className="sons-jouer petit vide" />}
            <div className="sons-resultat-texte">
              <span className="sons-resultat-titre">{a.nom}</span>
              <span className="aide">{id ? t('Sur Roblox') : t('Pas d’id Roblox (à définir dans la Bibliothèque)')}</span>
            </div>
            <BoutonAjouter fait={!!id && estAjoute(id)} disabled={!id} onClick={() => id && onAjouter(id, a.nom)} />
          </div>
        );
      })}
      {bibli && !bibli.length && <p className="aide sons-rien">{t('Aucun son dans la Bibliothèque.')}</p>}
    </div>
  );
}

function AjoutPc({ onAjouter, onMessage }: { onAjouter: (id: string, nom?: string) => void; onMessage: (m: string) => void }) {
  const [etape, setEtape] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  useEffect(() => api.surEtapeSon(setEtape), []);
  async function envoyer() {
    setEtape(t('Choix du fichier…'));
    setFait(null);
    try {
      const r = await api.envoyerSonPc();
      if (r) {
        onAjouter(r.id, r.nom);
        setFait(r.nom);
      }
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setEtape(null);
    }
  }
  return (
    <div className="sons-pc">
      <INuageEnvoi width={36} height={36} />
      <p>{t('Choisis un son (mp3, ogg, wav, flac) : Lupo l’envoie sur ton compte Roblox avec ta clé, puis l’ajoute à l’action.')}</p>
      <button className="bouton principal grand" disabled={!!etape} onClick={() => void envoyer()}>
        {etape ? <span className="tourne">✻</span> : <IDossier width={15} height={15} />} {t('Choisir un fichier…')}
      </button>
      {etape && <span className="aide">{etape}</span>}
      {fait && <span className="sons-fait-texte">✓ {t('« {n} » envoyé et ajouté.', { n: fait })}</span>}
      <span className="aide">{t('Roblox vérifie chaque son envoyé : il peut rester muet en jeu quelques minutes.')}</span>
    </div>
  );
}

function AjoutId({ estAjoute, onAjouter }: { estAjoute: (id: string) => boolean; onAjouter: (id: string, nom?: string) => void }) {
  const [texte, setTexte] = useState('');
  const m = /(\d{4,})/.exec(texte);
  const id = m ? `rbxassetid://${m[1]}` : null;
  return (
    <div className="sons-id-ajout">
      <p className="aide">{t('Colle un id ou un lien du Creator Store (ex. rbxassetid://9126047581).')}</p>
      <div className="sons-resultat">
        {id ? <Ecoute key={id} id={id} /> : <span className="sons-jouer petit vide" />}
        <input autoFocus className="sons-id-saisie" value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="rbxassetid://…" />
        <BoutonAjouter fait={!!id && estAjoute(id)} disabled={!id} onClick={() => id && onAjouter(id)} />
      </div>
    </div>
  );
}

/** Freesound : le son est rangé dans la Bibliothèque puis envoyé sur Roblox (il faut un id Roblox pour le jeu). */
function AjoutFreesound({ action, onAjouter, onMessage }: { action: string; onAjouter: (id: string, nom?: string) => void; onMessage: (m: string) => void }) {
  const [enCours, setEnCours] = useState<number | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [faits, setFaits] = useState<number[]>([]);
  useEffect(() => api.surEtapeSon(setEtape), []);
  async function ajouterFs(s: SonFreesound) {
    setEnCours(s.id);
    setEtape(null);
    try {
      const r = await api.ajouterFreesound(s);
      onAjouter(r.id, r.nom);
      setFaits((f) => [...f, s.id]);
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setEnCours(null);
      setEtape(null);
    }
  }
  return (
    <div className="sons-resultats sons-fs">
      <p className="aide sons-fs-aide">{etape ?? t('« Ajouter » range le son dans la Bibliothèque et l’envoie sur ton compte Roblox. Pour n’en garder qu’un morceau : bouton ✂ de l’onglet Sons.')}</p>
      <RechercheFreesound
        texteInitial={motsDe(action)}
        actions={(s) => (
          <BoutonAjouter fait={faits.includes(s.id)} disabled={enCours !== null} onClick={() => void ajouterFs(s)}>
            {enCours === s.id ? (
              <span className="tourne">✻</span>
            ) : (
              <>
                <IPlus width={13} height={13} /> {t('Ajouter')}
              </>
            )}
          </BoutonAjouter>
        )}
      />
    </div>
  );
}
