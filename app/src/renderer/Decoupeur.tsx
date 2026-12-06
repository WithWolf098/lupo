// Onglet Sons → « Découper un son » : ouvrir un son (PC, Lupo, Roblox, Freesound), garder un morceau (zoom, fondus,
// volume, écoute en boucle) et le ranger dans la Bibliothèque. La fenêtre reste ouverte pour découper d'autres morceaux.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FichierSons, SonFreesound, SonOuvert, VarianteSon } from '../shared/api';
import { api, messageErreur } from './api';
import { useAssetsProjet } from './Assets';
import { t } from './i18n';
import { IBibli, IBoucle, ICiseaux, IDossier, IGlobe, ILecture, ILoupe, ILoupePlus, ISon, IStop, IX } from './icones';
import { arreter, colonnes, crete, decoder, jouerMorceau, morceauEnWav, position, reglerBoucle, useLecture, type ReglagesMorceau } from './sonsAudio';

const CLE = 'decoupeur';
const CLE_APERCU = 'decoupeur-apercu';
const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return (m ? `${m}:${r < 10 ? '0' : ''}${r.toFixed(2)}` : `${r.toFixed(2)} s`).replace('.', ',');
};
const borne = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

interface Source {
  nom: string;
  tampon: AudioBuffer;
  /** Pour la Bibliothèque : d'où vient le son. */
  origine: string;
  tags: string[];
  licence?: 'cc0' | 'by';
}

type OngletSource = 'pc' | 'lupo' | 'roblox' | 'freesound';

export function Decoupeur({
  projet,
  sons,
  action,
  onAjouterAction,
  onFermer,
  onMessage,
}: {
  projet: string;
  sons: FichierSons;
  /** Action ouverte dans l'onglet Sons (le morceau peut lui être ajouté). */
  action: string | null;
  onAjouterAction: (v: VarianteSon) => void;
  onFermer: () => void;
  onMessage: (m: string) => void;
}) {
  const [onglet, setOnglet] = useState<OngletSource>('pc');
  const [source, setSource] = useState<Source | null>(null);
  const [chargement, setChargement] = useState<string | null>(null);
  const [glisse, setGlisse] = useState(false);

  useEffect(
    () => () => {
      reglerBoucle(false);
      arreter();
    },
    [],
  );

  const ouvrir = useCallback(
    async (charger: () => Promise<SonOuvert | null>, origine: (nom: string) => string, extra: Partial<Source> = {}) => {
      setChargement(t('Ouverture du son…'));
      try {
        const s = await charger();
        if (!s) return;
        const tampon = await decoder(s.octets);
        arreter();
        setSource({ nom: s.nom, tampon, origine: origine(s.nom), tags: [], ...extra });
      } catch (e) {
        onMessage(messageErreur(e));
      } finally {
        setChargement(null);
      }
    },
    [onMessage],
  );

  function deposer(e: React.DragEvent) {
    e.preventDefault();
    setGlisse(false);
    const f = e.dataTransfer.files[0];
    if (!f) return;
    void ouvrir(
      async () => ({ nom: f.name.replace(/\.[^.]+$/, ''), octets: new Uint8Array(await f.arrayBuffer()) }),
      () => f.name,
    );
  }

  const onglets: { id: OngletSource; nom: string; icone: ReactNode }[] = [
    { id: 'pc', nom: t('PC'), icone: <IDossier width={14} height={14} /> },
    { id: 'lupo', nom: 'Lupo', icone: <IBibli width={14} height={14} /> },
    { id: 'roblox', nom: 'Roblox', icone: <ISon width={14} height={14} /> },
    { id: 'freesound', nom: 'Freesound', icone: <IGlobe width={14} height={14} /> },
  ];

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div
        className={`modale decoupeur ${glisse ? 'glisse' : ''}`}
        role="dialog"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setGlisse(true);
          }
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setGlisse(false)}
        onDrop={deposer}
      >
        <div className="sons-fenetre-tete">
          <ICiseaux width={16} height={16} />
          <strong>{t('Découper un son')}</strong>
          <button className="bouton-icone" onClick={onFermer} title={t('Fermer')}>
            <IX width={16} height={16} />
          </button>
        </div>
        <div className="decoupeur-corps">
          <aside className="decoupeur-sources">
            <div className="pilules-choix decoupeur-onglets">
              {onglets.map((o) => (
                <button key={o.id} className={onglet === o.id ? 'actif' : ''} onClick={() => setOnglet(o.id)}>
                  {o.icone} {o.nom}
                </button>
              ))}
            </div>
            <div className="decoupeur-liste">
              {onglet === 'pc' && <SourcePc onOuvrir={() => void ouvrir(() => api.choisirSonPc(), (n) => n)} />}
              {onglet === 'lupo' && <SourceLupo projet={projet} onOuvrir={(c, o) => void ouvrir(c, o)} />}
              {onglet === 'roblox' && <SourceRoblox sons={sons} onOuvrir={(c, o) => void ouvrir(c, o)} />}
              {onglet === 'freesound' && (
                <SourceFreesound
                  onOuvrir={(s) =>
                    void ouvrir(
                      async () => ({ nom: s.nom, octets: await api.apercuFreesound(s.id, s.apercu) }),
                      () => `Freesound #${s.id} · ${s.auteur} · ${s.licence === 'cc0' ? 'CC0' : 'CC-BY (citer l’auteur)'} · ${s.page}`,
                      { licence: s.licence, tags: ['freesound', ...(s.licence === 'by' ? [`auteur ${s.auteur}`] : [])] },
                    )
                  }
                />
              )}
            </div>
          </aside>
          <section className="decoupeur-edition">
            {chargement ? (
              <div className="sons-vide">
                <span className="tourne">✻</span> {chargement}
              </div>
            ) : source ? (
              <Edition key={source.origine + source.tampon.length} source={source} action={action} onAjouterAction={onAjouterAction} onMessage={onMessage} />
            ) : (
              <div className="sons-vide decoupeur-vide">
                <ICiseaux width={40} height={40} />
                <strong>{t('Ouvre un son à gauche')}</strong>
                <p>{t('…ou glisse un fichier ici. Choisis le morceau à garder, donne-lui un nom, puis « Créer » : il arrive dans la Bibliothèque et tu peux en découper un autre.')}</p>
              </div>
            )}
          </section>
        </div>
        {glisse && <div className="decoupeur-depot">{t('Lâche le son pour l’ouvrir')}</div>}
      </div>
    </div>
  );
}

// ---------- Sources ----------

function SourcePc({ onOuvrir }: { onOuvrir: () => void }) {
  return (
    <div className="decoupeur-pc">
      <IDossier width={30} height={30} />
      <p>{t('mp3, wav, ogg, flac, m4a… (jusqu’à 60 Mo)')}</p>
      <button className="bouton principal" onClick={onOuvrir}>
        {t('Choisir un fichier…')}
      </button>
      <span className="aide">{t('ou glisse-le dans la fenêtre')}</span>
    </div>
  );
}

function SourceLupo({ projet, onOuvrir }: { projet: string; onOuvrir: (c: () => Promise<SonOuvert>, o: (nom: string) => string) => void }) {
  const assets = useAssetsProjet(projet);
  const [bibli, setBibli] = useState<{ id: string; nom: string; type: string }[] | null>(null);
  useEffect(() => {
    const charger = () =>
      void api
        .listeAssets()
        .then((l) => setBibli(l.filter((a) => a.type === 'son' || a.type === 'musique').map((a) => ({ id: a.id, nom: a.nom, type: a.type }))))
        .catch(() => setBibli([]));
    charger();
    return api.surBibliothequeChangee(charger);
  }, []);
  const duJeu = (assets ?? []).filter((a) => (a.type === 'son' || a.type === 'musique') && a.revisions.some((r) => r.fichier));
  return (
    <>
      <h4 className="sons-sous-titre">
        <IBibli width={13} height={13} /> {t('Bibliothèque')}
      </h4>
      {(bibli ?? []).map((a) => (
        <button key={a.id} className="decoupeur-ligne" onClick={() => onOuvrir(() => api.lireSonLocal({ bibli: a.id }), (n) => `Bibliothèque : ${n}`)}>
          <span className="decoupeur-ligne-nom">{a.nom}</span>
          <span className="aide">{a.type === 'musique' ? t('Musique') : t('Son')}</span>
        </button>
      ))}
      {bibli && !bibli.length && <p className="aide sons-rien">{t('Aucun son dans la Bibliothèque.')}</p>}
      <h4 className="sons-sous-titre">{t('Assets du jeu')}</h4>
      {duJeu.map((a) => {
        const rev = [...a.revisions].reverse().find((r) => r.fichier)!;
        return (
          <button key={a.id} className="decoupeur-ligne" onClick={() => onOuvrir(() => api.lireSonLocal({ projet, relatif: rev.fichier! }), (n) => `Assets du jeu : ${n}`)}>
            <span className="decoupeur-ligne-nom">{a.nom}</span>
            <span className="aide">{t('révision {n}', { n: rev.n })}</span>
          </button>
        );
      })}
      {assets && !duJeu.length && <p className="aide sons-rien">{t('Aucun son dans les assets du jeu.')}</p>}
    </>
  );
}

function SourceRoblox({ sons, onOuvrir }: { sons: FichierSons; onOuvrir: (c: () => Promise<SonOuvert>, o: (nom: string) => string) => void }) {
  const [texte, setTexte] = useState('');
  const m = /(\d{4,})/.exec(texte);
  const liste = useMemo(() => {
    const vus = new Map<string, string>();
    for (const [nom, a] of Object.entries(sons.actions)) for (const s of a.sons) if (!vus.has(s.id)) vus.set(s.id, s.nom ? `${s.nom} (${nom})` : nom);
    return [...vus.entries()];
  }, [sons]);
  const ouvrirId = (id: string, nom: string) => onOuvrir(async () => ({ nom, octets: await api.sonRoblox(id) }), () => `Roblox ${id}`);
  return (
    <>
      <form
        className="decoupeur-id"
        onSubmit={(e) => {
          e.preventDefault();
          if (m) ouvrirId(`rbxassetid://${m[1]}`, `Son ${m[1]}`);
        }}
      >
        <input value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={t('Id ou lien Roblox…')} />
        <button className="bouton" type="submit" disabled={!m}>
          {t('Ouvrir')}
        </button>
      </form>
      <p className="aide decoupeur-note">{t('Renvoyer sur Roblox un morceau du son de quelqu’un d’autre peut être refusé par Roblox.')}</p>
      <h4 className="sons-sous-titre">{t('Sons de ce jeu')}</h4>
      {liste.map(([id, nom]) => (
        <button key={id} className="decoupeur-ligne" onClick={() => ouvrirId(id, nom.replace(/ \(.*\)$/, ''))}>
          <span className="decoupeur-ligne-nom">{nom}</span>
          <span className="aide">{id.replace('rbxassetid://', '')}</span>
        </button>
      ))}
      {!liste.length && <p className="aide sons-rien">{t('Aucun son dans ce jeu.')}</p>}
    </>
  );
}

function SourceFreesound({ onOuvrir }: { onOuvrir: (s: SonFreesound) => void }) {
  return <RechercheFreesound onOuvrir={onOuvrir} />;
}

/** ▶ / ■ d'un aperçu Freesound (téléchargé une fois, puis en cache). */
export function EcouteFreesound({ s }: { s: SonFreesound }) {
  const lecture = useLecture();
  const cle = `${CLE_APERCU}#${s.id}`;
  const joue = lecture?.cle === cle;
  const [etat, setEtat] = useState<'' | 'charge' | 'erreur'>('');
  const [erreur, setErreur] = useState('');
  async function ecouter() {
    if (joue) return arreter();
    setEtat('charge');
    try {
      const tampon = await decoder(await api.apercuFreesound(s.id, s.apercu));
      await jouerMorceau(tampon, cle, { debut: 0, fin: tampon.duration, fonduEntree: 0, fonduSortie: 0, gain: 0.8 });
      setEtat('');
    } catch (e) {
      setEtat('erreur');
      setErreur(messageErreur(e));
    }
  }
  return (
    <button
      className={`sons-jouer petit ${joue ? 'joue' : ''} ${etat === 'erreur' ? 'erreur' : ''}`}
      onClick={() => void ecouter()}
      title={etat === 'erreur' ? erreur : joue ? t('Arrêter') : t('Écouter')}
    >
      {etat === 'charge' ? <span className="tourne">✻</span> : joue ? <IStop width={11} height={11} /> : <ILecture width={11} height={11} />}
    </button>
  );
}

/**
 * Recherche Freesound (découpeur et fenêtre « Ajouter un son »). `onOuvrir` : clic sur un résultat ;
 * `actions` : boutons à droite de chaque résultat.
 */
export function RechercheFreesound({
  texteInitial = '',
  onOuvrir,
  actions,
}: {
  texteInitial?: string;
  onOuvrir?: (s: SonFreesound) => void;
  actions?: (s: SonFreesound) => ReactNode;
}) {
  const [texte, setTexte] = useState(texteInitial);
  const [res, setRes] = useState<SonFreesound[] | null>(null);
  const [total, setTotal] = useState(0);
  const [suite, setSuite] = useState<number | undefined>();
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState('');

  const chercher = useCallback(async (q: string, page = 1) => {
    if (!q.trim()) return;
    setCharge(true);
    setErreur('');
    try {
      const r = await api.chercherFreesound(q, page);
      setRes((avant) => (page > 1 && avant ? [...avant, ...r.sons] : r.sons));
      setTotal(r.total);
      setSuite(r.suite);
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setCharge(false);
    }
  }, []);

  useEffect(() => {
    if (texteInitial) void chercher(texteInitial);
  }, [texteInitial, chercher]);

  return (
    <>
      <form
        className="decoupeur-id"
        onSubmit={(e) => {
          e.preventDefault();
          void chercher(texte);
        }}
      >
        <input autoFocus value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={t('ex. coin, whoosh, explosion…')} />
        <button className="bouton principal" type="submit" disabled={charge || !texte.trim()} title={t('Chercher')}>
          <ILoupe width={14} height={14} />
        </button>
      </form>
      <p className="aide decoupeur-note">{t('Seulement les sons libres (CC0) ou à citer (CC-BY) : les autres licences interdisent un jeu qui rapporte des Robux.')}</p>
      {erreur && (
        <p className="sons-erreur">
          {erreur}{' '}
          {/Réglages/.test(erreur) && (
            <a href="https://freesound.org/apiv2/apply" target="_blank" rel="noreferrer">
              {t('Obtenir une clé')}
            </a>
          )}
        </p>
      )}
      {res && <h4 className="sons-sous-titre">{t('{n} résultats', { n: total })}</h4>}
      {(res ?? []).map((s) => (
        <div key={s.id} className="decoupeur-ligne fs">
          <EcouteFreesound s={s} />
          <button className="decoupeur-ligne-texte" onClick={() => onOuvrir?.(s)} title={onOuvrir ? t('Ouvrir dans le découpeur') : undefined} disabled={!onOuvrir}>
            <span className="decoupeur-ligne-nom">{s.nom}</span>
            <span className="aide">
              {s.auteur} · {fmt(s.duree)}
            </span>
          </button>
          <span className={`decoupeur-licence ${s.licence}`} title={s.licence === 'cc0' ? t('Libre : rien à faire') : t('Libre si tu cites l’auteur (crédits du jeu)')}>
            {s.licence === 'cc0' ? 'CC0' : 'CC-BY'}
          </span>
          {actions?.(s)}
        </div>
      ))}
      {charge && (
        <p className="aide sons-rien">
          <span className="tourne">✻</span> {t('Recherche…')}
        </p>
      )}
      {res && !res.length && !charge && <p className="aide sons-rien">{t('Aucun son trouvé.')}</p>}
      {suite && !charge && (
        <button className="bouton sons-plus" onClick={() => void chercher(texte, suite)}>
          {t('Voir plus')}
        </button>
      )}
    </>
  );
}


// ---------- Édition ----------

function Edition({ source, action, onAjouterAction, onMessage }: { source: Source; action: string | null; onAjouterAction: (v: VarianteSon) => void; onMessage: (m: string) => void }) {
  const duree = source.tampon.duration;
  const [zone, setZone] = useState<[number, number]>(() => [0, Math.min(duree, 2)]);
  const [vue, setVue] = useState<[number, number]>([0, duree]);
  const [fonduEntree, setFonduEntree] = useState(0.005);
  const [fonduSortie, setFonduSortie] = useState(0.03);
  const [gain, setGain] = useState(1);
  const [boucle, setBoucle] = useState(false);
  const [nom, setNom] = useState(`${source.nom} 1`);
  const [compteur, setCompteur] = useState(1);
  const [versRoblox, setVersRoblox] = useState(false);
  const [creation, setCreation] = useState<string | null>(null);
  const [crees, setCrees] = useState<{ nom: string; roblox?: boolean; erreur?: string }[]>([]);
  const lecture = useLecture();
  const joue = lecture?.cle === CLE;

  const m: ReglagesMorceau = { debut: zone[0], fin: zone[1], fonduEntree, fonduSortie, gain };
  const mRef = useRef(m);
  mRef.current = m;

  useEffect(() => api.surEtapeSon((e) => setCreation(e)), []);
  useEffect(() => {
    reglerBoucle(boucle);
  }, [boucle]);

  const ecouter = useCallback(
    (depuis?: number) => {
      if (joue && depuis === undefined) return arreter();
      void jouerMorceau(source.tampon, CLE, mRef.current, depuis).catch((e) => onMessage(messageErreur(e)));
    },
    [joue, source.tampon, onMessage],
  );

  // Espace = écouter / arrêter (pas pendant la saisie)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement)?.closest('input, textarea')) return;
      e.preventDefault();
      ecouter();
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [ecouter]);

  // Réglages changés pendant la lecture : on relance depuis la position actuelle.
  const cleReglages = `${zone[0]}|${zone[1]}|${fonduEntree}|${fonduSortie}|${gain}`;
  const precedente = useRef(cleReglages);
  useEffect(() => {
    if (precedente.current === cleReglages) return;
    precedente.current = cleReglages;
    if (!joue) return;
    const p = position(CLE);
    const d = setTimeout(() => void jouerMorceau(source.tampon, CLE, mRef.current, p ?? undefined).catch(() => {}), 120);
    return () => clearTimeout(d);
  }, [cleReglages, joue, source.tampon]);

  async function creer() {
    const n = nom.trim();
    if (!n) return onMessage(t('Donne un nom au son.'));
    setCreation(t('Fabrication du morceau…'));
    try {
      const octets = await morceauEnWav(source.tampon, m);
      const r = await api.creerSonBibli({
        nom: n,
        octets,
        source: `${source.origine} · ${fmt(zone[0])} → ${fmt(zone[1])}`,
        tags: ['découpé', ...source.tags],
        roblox: versRoblox && !!action,
      });
      if (r.robloxId && action) onAjouterAction({ id: r.robloxId, nom: n, volume: 0.5, vitesse: 1 });
      setCrees((c) => [{ nom: n, roblox: !!r.robloxId, erreur: r.erreurRoblox }, ...c]);
      if (r.erreurRoblox) onMessage(t('Rangé dans la Bibliothèque, mais l’envoi sur Roblox a échoué : {e}', { e: r.erreurRoblox }));
      const suivant = compteur + 1;
      setCompteur(suivant);
      setNom(`${source.nom} ${suivant}`);
    } catch (e) {
      onMessage(messageErreur(e));
    } finally {
      setCreation(null);
    }
  }

  const longueur = zone[1] - zone[0];
  return (
    <div className="decoupeur-ed">
      <div className="decoupeur-ed-tete">
        <div className="decoupeur-titre">
          <strong>{source.nom}</strong>
          <span className="aide">
            {fmt(duree)} · {source.tampon.numberOfChannels > 1 ? t('stéréo') : t('mono')}
          </span>
          {source.licence && <span className={`decoupeur-licence ${source.licence}`}>{source.licence === 'cc0' ? 'CC0' : t('CC-BY · cite l’auteur')}</span>}
        </div>
        <div className="decoupeur-zoom">
          <button className="bouton-icone" title={t('Zoomer sur la zone')} onClick={() => setVue(cadrer(zone, duree))}>
            <ILoupePlus width={15} height={15} />
          </button>
          <button className="bouton-tout" onClick={() => setVue([0, duree])} disabled={vue[0] === 0 && vue[1] === duree}>
            {t('Tout voir')}
          </button>
        </div>
      </div>

      <GrandeOnde tampon={source.tampon} zone={zone} vue={vue} gain={gain} onZone={setZone} onVue={setVue} onEcouterDepuis={(x) => ecouter(x)} />
      <Apercu tampon={source.tampon} zone={zone} vue={vue} onVue={setVue} />
      <p className="aide decoupeur-astuce">{t('Glisse sur l’onde pour choisir le morceau · molette = zoom · Maj + molette = défiler · clic = écouter depuis là · Espace = écouter')}</p>

      <div className="decoupeur-reglages">
        <div className="decoupeur-lecture">
          <button className={`sons-jouer ${joue ? 'joue' : ''}`} onClick={() => ecouter()} title={joue ? t('Arrêter') : t('Écouter le morceau')}>
            {joue ? <IStop width={14} height={14} /> : <ILecture width={14} height={14} />}
          </button>
          <button className={`decoupeur-boucle ${boucle ? 'actif' : ''}`} onClick={() => setBoucle((b) => !b)} title={t('Écouter en boucle')}>
            <IBoucle width={15} height={15} /> {t('Boucle')}
          </button>
          <div className="decoupeur-temps">
            <ChampTemps valeur={zone[0]} onChange={(v) => setZone(([, b]) => [borne(v, 0, b - 0.01), b])} />
            <span>→</span>
            <ChampTemps valeur={zone[1]} onChange={(v) => setZone(([a]) => [a, borne(v, a + 0.01, duree)])} />
            <span className="decoupeur-longueur">{fmt(longueur)}</span>
          </div>
        </div>
        <div className="sons-reglage">
          <span>{t('Fondu au début')}</span>
          <Reglette valeur={fonduEntree} min={0} max={Math.min(2, longueur / 2)} pas={0.005} texte={(v) => (v ? `${Math.round(v * 1000)} ms` : t('aucun'))} onChange={setFonduEntree} />
        </div>
        <div className="sons-reglage">
          <span>{t('Fondu à la fin')}</span>
          <Reglette valeur={fonduSortie} min={0} max={Math.min(2, longueur / 2)} pas={0.005} texte={(v) => (v ? `${Math.round(v * 1000)} ms` : t('aucun'))} onChange={setFonduSortie} />
        </div>
        <div className="sons-reglage">
          <span>{t('Volume')}</span>
          <Reglette valeur={gain} min={0} max={4} pas={0.01} texte={(v) => `${Math.round(v * 100)} %`} onChange={setGain} />
          <button
            className="sons-remettre"
            title={t('Le plus fort possible sans saturer')}
            onClick={() => {
              const c = crete(source.tampon, zone[0], zone[1]);
              if (c > 0) setGain(Math.min(4, Math.round((0.95 / c) * 100) / 100));
            }}
          >
            {t('Au plus fort')}
          </button>
        </div>
      </div>

      <div className="decoupeur-pied">
        <label className="decoupeur-nom">
          <span>{t('Nom')}</span>
          <input value={nom} onChange={(e) => setNom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !creation && void creer()} />
        </label>
        <label className={`decoupeur-case ${action ? '' : 'inactif'}`} title={action ? '' : t('Ouvre une action dans l’onglet Sons pour lui ajouter le morceau')}>
          <input type="checkbox" checked={versRoblox && !!action} disabled={!action} onChange={(e) => setVersRoblox(e.target.checked)} />
          <span>{action ? t('Envoyer sur Roblox et ajouter à « {n} »', { n: action }) : t('Envoyer sur Roblox et ajouter à une action')}</span>
        </label>
        <button className="bouton principal grand decoupeur-creer" disabled={!!creation} onClick={() => void creer()}>
          {creation ? <span className="tourne">✻</span> : <ICiseaux width={15} height={15} />} {t('Créer')}
        </button>
      </div>
      {(creation || crees.length > 0) && (
        <div className="decoupeur-crees">
          {creation && <span className="aide">{creation}</span>}
          {crees.map((c, i) => (
            <span key={i} className={`decoupeur-cree ${c.erreur ? 'erreur' : ''}`} title={c.erreur}>
              ✓ {c.nom}
              {c.roblox && <em>Roblox</em>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Vue centrée sur la zone, avec un peu de marge. */
function cadrer([a, b]: [number, number], duree: number): [number, number] {
  const marge = Math.max(0.05, (b - a) * 0.25);
  return [Math.max(0, a - marge), Math.min(duree, b + marge)];
}

function ChampTemps({ valeur, onChange }: { valeur: number; onChange: (v: number) => void }) {
  const [texte, setTexte] = useState<string | null>(null);
  return (
    <input
      className="decoupeur-champ"
      value={texte ?? valeur.toFixed(2).replace('.', ',')}
      onFocus={() => setTexte(valeur.toFixed(2).replace('.', ','))}
      onChange={(e) => setTexte(e.target.value)}
      onBlur={() => {
        const v = Number((texte ?? '').replace(',', '.'));
        if (Number.isFinite(v)) onChange(v);
        setTexte(null);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Reglette({ valeur, min, max, pas, texte, onChange }: { valeur: number; min: number; max: number; pas: number; texte: (v: number) => string; onChange: (v: number) => void }) {
  const v = Math.min(max, valeur);
  const pc = max > min ? ((v - min) / (max - min)) * 100 : 0;
  return (
    <div className="modele-curseur sons-curseur">
      <input type="range" min={min} max={max} step={pas} value={v} style={{ ['--pc' as string]: `${pc}%` }} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="modele-valeur">{texte(valeur)}</span>
    </div>
  );
}

// ---------- Grande onde (zoom, sélection, tête de lecture) ----------

const HAUTEUR = 170;

function GrandeOnde({
  tampon,
  zone,
  vue,
  gain,
  onZone,
  onVue,
  onEcouterDepuis,
}: {
  tampon: AudioBuffer;
  zone: [number, number];
  vue: [number, number];
  gain: number;
  onZone: (z: [number, number]) => void;
  onVue: (v: [number, number]) => void;
  onEcouterDepuis: (t: number) => void;
}) {
  const boite = useRef<HTMLDivElement>(null);
  const toile = useRef<HTMLCanvasElement>(null);
  const tete = useRef<HTMLDivElement>(null);
  const [largeur, setLargeur] = useState(0);
  const lecture = useLecture();
  const duree = tampon.duration;
  // Onde agrandie selon le pic du son (un son discret reste lisible).
  const pic = useMemo(() => crete(tampon, 0, tampon.duration) || 1, [tampon]);
  const [v0, v1] = vue;
  const versT = (x: number) => v0 + (x / Math.max(1, largeur)) * (v1 - v0);
  const versX = (s: number) => ((s - v0) / (v1 - v0)) * largeur;

  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargeur(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = toile.current;
    if (!c || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = largeur * dpr;
    c.height = HAUTEUR * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, largeur, HAUTEUR);
    const css = getComputedStyle(c);
    const accent = css.getPropertyValue('--accent').trim() || '#4cc97f';
    const eteint = css.getPropertyValue('--bord-fort').trim() || '#3a342d';
    const attenue = css.getPropertyValue('--attenue').trim() || '#958c80';
    const haut = 18; // règle des temps
    const h = HAUTEUR - haut;
    const milieu = haut + h / 2;
    // Règle
    const pasT = pasRegle((v1 - v0) / Math.max(1, largeur / 90));
    g.fillStyle = attenue;
    g.font = '10px Cascadia Code, Consolas, monospace';
    g.globalAlpha = 0.8;
    for (let s = Math.ceil(v0 / pasT) * pasT; s <= v1; s += pasT) {
      const x = versX(s);
      g.fillRect(x, 0, 1, 5);
      g.fillText(fmt(s), x + 3, 11);
    }
    // Onde
    const n = Math.max(10, Math.floor(largeur / 2));
    const { min, max } = colonnes(tampon, v0, v1, n);
    const echelle = ((h / 2 - 4) / pic) * Math.min(1, gain);
    for (let i = 0; i < n; i++) {
      const s = v0 + ((v1 - v0) * i) / n;
      const dedans = s >= zone[0] && s <= zone[1];
      g.fillStyle = dedans ? accent : eteint;
      g.globalAlpha = dedans ? 0.95 : 0.7;
      const y0 = milieu - max[i] * echelle;
      const y1 = milieu - min[i] * echelle;
      g.fillRect(i * 2, y0, 1.5, Math.max(1, y1 - y0));
    }
    // Ligne du milieu
    g.globalAlpha = 0.25;
    g.fillStyle = attenue;
    g.fillRect(0, milieu, largeur, 1);
  }, [tampon, largeur, v0, v1, zone, gain, pic]);

  // Tête de lecture
  useEffect(() => {
    if (lecture?.cle !== CLE) {
      if (tete.current) tete.current.style.opacity = '0';
      return;
    }
    let raf = 0;
    const tour = () => {
      const p = position(CLE);
      if (tete.current && p !== null) {
        const x = ((p - v0) / (v1 - v0)) * 100;
        tete.current.style.opacity = x >= 0 && x <= 100 ? '1' : '0';
        tete.current.style.left = `${x}%`;
      }
      raf = requestAnimationFrame(tour);
    };
    tour();
    return () => cancelAnimationFrame(raf);
  }, [lecture, v0, v1]);

  // Molette : zoom autour du curseur, Maj = défiler.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const f = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const span = v1 - v0;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const d = ((e.shiftKey ? e.deltaY : e.deltaX) / r.width) * span;
        const a = borne(v0 + d, 0, duree - span);
        onVue([a, a + span]);
        return;
      }
      const centre = v0 + ((e.clientX - r.left) / r.width) * span;
      const nouveau = borne(span * Math.pow(1.0018, e.deltaY), Math.min(0.05, duree), duree);
      const k = (centre - v0) / span;
      const a = borne(centre - k * nouveau, 0, duree - nouveau);
      onVue([a, a + nouveau]);
    };
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, [v0, v1, duree, onVue]);

  function attraper(e: React.PointerEvent, quoi: 'nouvelle' | 'debut' | 'fin' | 'deplacer') {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = boite.current!;
    const r = el.getBoundingClientRect();
    const id = e.pointerId;
    const tDepart = versT(e.clientX - r.left);
    const zoneDepart = zone;
    let bouge = false;
    const bouger = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (Math.abs(ev.clientX - e.clientX) > 3) bouge = true;
      if (!bouge) return;
      const s = borne(versT(ev.clientX - r.left), 0, duree);
      if (quoi === 'nouvelle') onZone(s < tDepart ? [s, tDepart] : [tDepart, Math.max(s, tDepart + 0.01)]);
      else if (quoi === 'debut') onZone([Math.min(s, zone[1] - 0.01), zone[1]]);
      else if (quoi === 'fin') onZone([zone[0], Math.max(s, zone[0] + 0.01)]);
      else {
        const l = zoneDepart[1] - zoneDepart[0];
        const a = borne(zoneDepart[0] + (s - tDepart), 0, duree - l);
        onZone([a, a + l]);
      }
    };
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      if (!bouge && (quoi === 'nouvelle' || quoi === 'deplacer')) {
        // Simple clic : écouter depuis là (dans la zone), sinon déplacer la zone ici.
        if (tDepart >= zone[0] && tDepart < zone[1]) onEcouterDepuis(tDepart);
        else {
          const l = zone[1] - zone[0];
          const a = borne(tDepart, 0, duree - Math.min(l, duree));
          onZone([a, Math.min(duree, a + l)]);
        }
      }
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
  }

  const xa = versX(zone[0]);
  const xb = versX(zone[1]);
  return (
    <div className="decoupeur-onde" ref={boite} onPointerDown={(e) => attraper(e, 'nouvelle')}>
      <canvas ref={toile} style={{ width: '100%', height: HAUTEUR }} />
      <div className="decoupeur-zone" style={{ left: xa, width: Math.max(1, xb - xa) }} onPointerDown={(e) => attraper(e, 'deplacer')} />
      <div className="sons-poignee grande" style={{ left: xa }} onPointerDown={(e) => attraper(e, 'debut')} title={fmt(zone[0])}>
        <span />
      </div>
      <div className="sons-poignee grande" style={{ left: xb }} onPointerDown={(e) => attraper(e, 'fin')} title={fmt(zone[1])}>
        <span />
      </div>
      <div className="sons-tete-lecture" ref={tete} />
    </div>
  );
}

function pasRegle(brut: number): number {
  const pas = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  return pas.find((p) => p >= brut) ?? 600;
}

/** Petite onde entière sous la grande : la partie vue est encadrée (cliquer / glisser pour se déplacer). */
function Apercu({ tampon, zone, vue, onVue }: { tampon: AudioBuffer; zone: [number, number]; vue: [number, number]; onVue: (v: [number, number]) => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const toile = useRef<HTMLCanvasElement>(null);
  const [largeur, setLargeur] = useState(0);
  const duree = tampon.duration;
  const pic = useMemo(() => crete(tampon, 0, tampon.duration) || 1, [tampon]);
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargeur(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = toile.current;
    if (!c || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    const h = 34;
    c.width = largeur * dpr;
    c.height = h * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const css = getComputedStyle(c);
    const accent = css.getPropertyValue('--accent').trim() || '#4cc97f';
    const eteint = css.getPropertyValue('--bord-fort').trim() || '#3a342d';
    const n = Math.max(10, Math.floor(largeur / 2));
    const { min, max } = colonnes(tampon, 0, duree, n);
    for (let i = 0; i < n; i++) {
      const s = (duree * i) / n;
      g.fillStyle = s >= zone[0] && s <= zone[1] ? accent : eteint;
      const y0 = h / 2 - (max[i] / pic) * (h / 2 - 2);
      const y1 = h / 2 - (min[i] / pic) * (h / 2 - 2);
      g.fillRect(i * 2, y0, 1.5, Math.max(1, y1 - y0));
    }
  }, [tampon, largeur, zone, duree, pic]);

  function attraper(e: React.PointerEvent) {
    e.preventDefault();
    const r = boite.current!.getBoundingClientRect();
    const span = vue[1] - vue[0];
    const aller = (x: number) => {
      const centre = ((x - r.left) / r.width) * duree;
      const a = borne(centre - span / 2, 0, duree - span);
      onVue([a, a + span]);
    };
    aller(e.clientX);
    const id = e.pointerId;
    const bouger = (ev: PointerEvent) => ev.pointerId === id && aller(ev.clientX);
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
  }

  const complet = vue[0] <= 0 && vue[1] >= duree;
  return (
    <div className="decoupeur-apercu" ref={boite} onPointerDown={attraper}>
      <canvas ref={toile} style={{ width: '100%', height: 34 }} />
      {!complet && <div className="decoupeur-cadre" style={{ left: `${(vue[0] / duree) * 100}%`, width: `${((vue[1] - vue[0]) / duree) * 100}%` }} />}
    </div>
  );
}
