import { useCallback, useEffect, useRef, useState } from 'react';
import type { BilanRestauration, ChangementVersion, EtatSynchro, Projet, VersionProjet } from '../shared/api';
import { api } from './api';
import { ControlePublication } from './ControlePublication';
import { langage, monaco, nonEnregistresDe } from './monaco';
import { t, tn, langueActuelle } from './i18n';
import { IChevron, ICoche, ICrayon, IEtincelle, IPlume, IRestaurer, ISync, IX } from './icones';

const sansPrefixe = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** « il y a 5 min », « à 14:32 » (aujourd'hui / hier), sinon la date. */
function quand(iso: string): string {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return t('à l’instant');
  if (s < 3600) return t('il y a {n} min', { n: Math.floor(s / 60) });
  return t('à {heure}', { heure: d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) });
}

const loc = () => (langueActuelle() === 'en' ? 'en-US' : 'fr-FR');

function jour(iso: string): string {
  const d = new Date(iso);
  const auj = new Date();
  const hier = new Date(auj.getTime() - 86_400_000);
  if (d.toDateString() === auj.toDateString()) return t('Aujourd’hui');
  if (d.toDateString() === hier.toDateString()) return t('Hier');
  return d.toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' });
}

function IconeVersion({ v }: { v: VersionProjet }) {
  if (v.publiee || v.type === 'publication') return <IPlume width={13} height={13} />;
  if (v.type === 'agent') return <IEtincelle width={12} height={12} />;
  if (v.type === 'restauration' || v.type === 'avantRestauration') return <IRestaurer width={13} height={13} />;
  return <ICrayon width={12} height={12} />;
}

/** Panneau compagnon « Versions » : points de retour du projet, créés tout seuls. */
export function Versions({ projet, onMessage }: { projet: Projet; onMessage: (m: string) => void }) {
  const [versions, setVersions] = useState<VersionProjet[] | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [changements, setChangements] = useState<ChangementVersion[] | null>(null);
  const [restaurer, setRestaurer] = useState<VersionProjet | null>(null);
  const [comparer, setComparer] = useState<{ v: VersionProjet; chemin: string } | null>(null);
  const [publier, setPublier] = useState(false);
  const [, setHorloge] = useState(0);

  const charger = useCallback(() => {
    void api
      .listerVersions(projet.chemin)
      .then(setVersions)
      .catch((e) => onMessage(sansPrefixe(e)));
  }, [projet.chemin, onMessage]);

  useEffect(charger, [charger]);
  useEffect(() => api.surVersions((p) => p === projet.chemin && charger()), [projet.chemin, charger]);
  // « il y a 5 min » avance tout seul.
  useEffect(() => {
    const iv = setInterval(() => setHorloge((n) => n + 1), 30_000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    setChangements(null);
    if (!ouverte) return;
    void api
      .changementsVersion(projet.chemin, ouverte)
      .then(setChangements)
      .catch((e) => onMessage(sansPrefixe(e)));
  }, [ouverte, projet.chemin, onMessage]);

  async function garderMaintenant() {
    try {
      const v = await api.creerVersion(projet.chemin, 'Gardée à la main', 'Toi');
      onMessage(v ? t('Version gardée.') : t('Rien n’a changé depuis la dernière version.'));
    } catch (e) {
      onMessage(sansPrefixe(e));
    }
  }

  let jourPrecedent = '';
  return (
    <div className="panneau versions">
      <div className="panneau-titre">
        <span>{t('Versions')}</span>
        <span className="versions-boutons">
          <button className="bouton-lien" onClick={() => void garderMaintenant()} title={t('Créer une version de l’état actuel du projet')}>
            {t('Garder maintenant')}
          </button>
          <button className="bouton-publier" onClick={() => setPublier(true)} title={t('Publier le jeu sur Roblox (depuis Studio)')}>
            <IPlume width={13} height={13} /> {t('Publier')}
          </button>
        </span>
      </div>
      <div className="versions-corps">
        {versions && !versions.length && (
          <p className="versions-vide">
            {t(
              'Aucune version pour l’instant. Lupo en crée une toute seule à la fin de chaque tour d’un agent et après tes modifications : tu pourras revenir en arrière à tout moment.',
            )}
          </p>
        )}
        {versions?.map((v, i) => {
          const j = jour(v.date);
          const titreJour = j !== jourPrecedent ? j : null;
          jourPrecedent = j;
          const estOuverte = ouverte === v.id;
          return (
            <div key={v.id}>
              {titreJour && <div className="versions-jour">{titreJour}</div>}
              <div className={`version ${estOuverte ? 'ouverte' : ''} type-${v.type} ${v.publiee ? 'publiee' : ''}`}>
                <button className="version-ligne" onClick={() => setOuverte(estOuverte ? null : v.id)}>
                  <span className="version-icone">
                    <IconeVersion v={v} />
                  </span>
                  <span className="version-texte">
                    <strong title={v.titre}>{v.titre}</strong>
                    <span className="version-infos">
                      {quand(v.date)}
                      {v.auteur && ` · ${v.auteur}`}
                      {i === 0 && <em className="version-actuelle">{t('actuelle')}</em>}
                    </span>
                  </span>
                  <span className="version-compte">
                    {v.ajoutes > 0 && <span className="plus">+{v.ajoutes}</span>}
                    {v.modifies > 0 && <span className="modif">~{v.modifies}</span>}
                    {v.supprimes > 0 && <span className="moins">−{v.supprimes}</span>}
                  </span>
                  <IChevron width={13} height={13} className={`chevron ${estOuverte ? 'ouvert' : ''}`} />
                </button>
                {estOuverte && (
                  <div className="version-details">
                    {changements === null ? (
                      <p className="aide">{t('Lecture…')}</p>
                    ) : changements.length ? (
                      <ul className="version-fichiers">
                        {changements.map((c) => (
                          <li key={c.chemin}>
                            <button onClick={() => setComparer({ v, chemin: c.chemin })} title={t('Voir l’avant / après de {chemin}', { chemin: c.chemin })}>
                              <span className={`etat-fichier ${c.etat}`}>{c.etat === 'ajoute' ? '+' : c.etat === 'supprime' ? '−' : '~'}</span>
                              <span className="nom">{c.chemin.split('/').pop()}</span>
                              <span className="chemin-relatif">{c.chemin.split('/').slice(0, -1).join('/')}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="aide">{t('Aucun fichier changé (même état que la version d’avant).')}</p>
                    )}
                    <div className="version-actions">
                      <span className="aide">{tn(v.fichiers, '{n} fichier dans cette version', '{n} fichiers dans cette version')}</span>
                      <button className="bouton" onClick={() => setRestaurer(v)}>
                        <IRestaurer width={13} height={13} /> {t('Revenir ici')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {restaurer && (
        <FenetreRestauration
          projet={projet}
          version={restaurer}
          onFermer={() => setRestaurer(null)}
          onFini={(b) => {
            setRestaurer(null);
            setOuverte(null);
            const n = b.modifies.length + b.recrees.length + b.supprimes.length;
            onMessage(
              tn(n, 'Projet remis comme dans « {titre} » ({n} fichier).', 'Projet remis comme dans « {titre} » ({n} fichiers).', { titre: restaurer.titre }),
            );
          }}
        />
      )}
      {publier && (
        <FenetrePublication
          projet={projet}
          onFermer={() => setPublier(false)}
          onFini={(redemarres) => {
            setPublier(false);
            onMessage(redemarres ? t('Publication notée · serveurs redémarrés en douceur (10 min).') : t('Publication notée : la version porte la plume.'));
          }}
        />
      )}
      {comparer && <FenetreComparaison projet={projet} version={comparer.v} chemin={comparer.chemin} onFermer={() => setComparer(null)} />}
    </div>
  );
}

function ListeChemins({ titre, chemins, classe }: { titre: string; chemins: string[]; classe: string }) {
  if (!chemins.length) return null;
  return (
    <>
      <h3>
        {t(titre)} ({chemins.length})
      </h3>
      <ul className="liste-non-enregistres">
        {chemins.map((c) => (
          <li key={c} title={c}>
            <span className={`etat-fichier ${classe}`}>{classe === 'ajoute' ? '+' : classe === 'supprime' ? '−' : '~'}</span>
            {c.split('/').pop()}
            <span className="chemin-relatif">{c.split('/').slice(0, -1).join('/')}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function FenetreRestauration({
  projet,
  version,
  onFermer,
  onFini,
}: {
  projet: Projet;
  version: VersionProjet;
  onFermer: () => void;
  onFini: (b: BilanRestauration) => void;
}) {
  const [bilan, setBilan] = useState<BilanRestauration | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const nonEnregistres = nonEnregistresDe(projet.chemin);

  useEffect(() => {
    void api
      .apercuRestauration(projet.chemin, version.id)
      .then(setBilan)
      .catch((e) => setErreur(sansPrefixe(e)));
  }, [projet.chemin, version.id]);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !enCours && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [enCours, onFermer]);

  async function confirmer() {
    setEnCours(true);
    try {
      onFini(await api.restaurerVersion(projet.chemin, version.id));
    } catch (e) {
      setErreur(sansPrefixe(e));
      setEnCours(false);
    }
  }

  const rien = bilan && !bilan.modifies.length && !bilan.recrees.length && !bilan.supprimes.length;
  const date = new Date(version.date).toLocaleString(loc(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !enCours && onFermer()}>
      <div className="modale restauration" role="alertdialog" aria-labelledby="titre-restauration">
        <h2 id="titre-restauration">{t('Revenir à cette version ?')}</h2>
        <p className="restauration-version">
          <strong>{version.titre}</strong>
          <span className="aide">
            {date}
            {version.auteur && ` · ${version.auteur}`}
          </span>
        </p>
        {!bilan && !erreur && <p className="aide">{t('Comparaison avec le projet actuel…')}</p>}
        {rien && <p className="aide">{t('Le projet est déjà exactement dans cet état : rien à changer.')}</p>}
        {bilan && !rien && (
          <>
            <ListeChemins titre="Remis comme avant" chemins={bilan.modifies} classe="modifie" />
            <ListeChemins titre="Recréés" chemins={bilan.recrees} classe="ajoute" />
            <ListeChemins titre="Supprimés (créés depuis)" chemins={bilan.supprimes} classe="supprime" />
            <p className="aide">{t('L’état actuel est d’abord gardé dans une version : tu pourras toujours revenir en arrière.')}</p>
          </>
        )}
        {nonEnregistres.length > 0 && bilan && !rien && (
          <p className="restauration-alerte">
            {tn(
              nonEnregistres.length,
              'Un fichier ouvert a des modifications non enregistrées : elles ne sont pas dans les versions. Enregistre-les d’abord (Ctrl+S) si tu veux les garder.',
              '{n} fichiers ouverts ont des modifications non enregistrées : elles ne sont pas dans les versions. Enregistre-les d’abord (Ctrl+S) si tu veux les garder.',
            )}
          </p>
        )}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          <button className="bouton" disabled={enCours} onClick={onFermer}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={enCours || !bilan || !!rien} autoFocus onClick={() => void confirmer()}>
            <IRestaurer width={13} height={13} /> {enCours ? t('Retour en cours…') : t('Revenir à cette version')}
          </button>
        </div>
      </div>
    </div>
  );
}

type Verif = { etat: 'ok' | 'attente' | 'non'; texte: string };

/** Ce que Lupo peut vérifier avant une publication : code compilé et reçu par Studio. */
function verifications(e: EtatSynchro | null): Verif[] | null {
  if (!e) return null;
  if (!e.actif) return [{ etat: 'attente', texte: t('La synchro avec Studio n’est pas active : vérifie toi-même que Studio a le dernier code.') }];
  const l: Verif[] = [];
  if (e.compilation === 'ok') l.push({ etat: 'ok', texte: t('Le code compile sans erreur') });
  else if (e.compilation === 'erreurs')
    l.push({
      etat: 'non',
      texte:
        e.erreurs === undefined
          ? t('Le code a des erreurs à corriger : Studio n’a pas reçu les derniers changements')
          : tn(
              e.erreurs,
              'Le code a {n} erreur à corriger : Studio n’a pas reçu les derniers changements',
              'Le code a {n} erreurs à corriger : Studio n’a pas reçu les derniers changements',
            ),
    });
  else l.push({ etat: 'attente', texte: t('Compilation du code en cours…') });
  const s = e.studios.find((x) => x.etat === 'ok') ?? e.studios[0];
  if (!s) l.push({ etat: 'non', texte: t('Aucun Studio relié : ouvre la place du jeu dans Roblox Studio') });
  else if (s.etat === 'ok') l.push({ etat: 'ok', texte: t('Studio (« {nom} ») a le dernier code', { nom: s.nom }) });
  else if (s.etat === 'envoi' || s.etat === 'attente') l.push({ etat: 'attente', texte: t('Envoi du code à Studio (« {nom} »)…', { nom: s.nom }) });
  else
    l.push({
      etat: 'non',
      texte:
        s.etat === 'conflit'
          ? t('La place « {nom} » contient le code d’un autre projet', { nom: s.nom })
          : s.message
            ? t('Studio n’a pas reçu le code : {message}', { message: s.message })
            : t('Studio n’a pas reçu le code'),
    });
  if (s?.manuelsTotal)
    l.push({
      etat: 'non',
      texte: tn(
        s.manuelsTotal,
        '{n} changement fait à la main dans Studio sur le code de Lupo (barre d’état → Synchro)',
        '{n} changements faits à la main dans Studio sur le code de Lupo (barre d’état → Synchro)',
      ),
    });
  return l;
}

/**
 * Publier (façon « Studio ») : Lupo vérifie la synchro, tu publies dans Studio, puis « J'ai publié » pose la plume.
 * Jeu relié : Lupo propose ensuite de redémarrer en douceur les serveurs restés sur l'ancienne version.
 */
function FenetrePublication({ projet, onFermer, onFini }: { projet: Projet; onFermer: () => void; onFini: (redemarres: boolean) => void }) {
  const [etat, setEtat] = useState<EtatSynchro | null>(null);
  const [note, setNote] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [jeuRelie, setJeuRelie] = useState(false);
  const [publiee, setPubliee] = useState(false);

  useEffect(() => {
    void api
      .infosJeuRoblox(projet.chemin)
      .then((i) => setJeuRelie(!!i.jeu?.universeId))
      .catch(() => {});
  }, [projet.chemin]);

  useEffect(() => {
    void api
      .etatSynchro(projet.chemin)
      .then(setEtat)
      .catch(() => setEtat({ actif: false, compilation: 'inconnue', scripts: 0, studios: [] }));
    return api.surEtatSynchro((p, e) => p === projet.chemin && setEtat(e));
  }, [projet.chemin]);

  // Une fois la publication notée, fermer (Échap, clic à côté) = « Plus tard ».
  const fermer = useCallback(() => (publiee ? onFini(false) : onFermer()), [publiee, onFini, onFermer]);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !enCours && fermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [enCours, fermer]);

  async function confirmer() {
    setEnCours(true);
    try {
      await api.marquerPubliee(projet.chemin, note);
      if (!jeuRelie) return onFini(false);
      setPubliee(true);
      setEnCours(false);
    } catch (e) {
      setErreur(sansPrefixe(e));
      setEnCours(false);
    }
  }

  async function redemarrer() {
    setEnCours(true);
    setErreur(null);
    try {
      await api.redemarrerServeurs(projet.chemin);
      onFini(true);
    } catch (e) {
      setErreur(sansPrefixe(e));
      setEnCours(false);
    }
  }

  if (publiee)
    return (
      <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !enCours && fermer()}>
        <div className="modale publication" role="dialog" aria-labelledby="titre-publication">
          <h2 id="titre-publication">{t('Publication notée')}</h2>
          <h3>{t('4 · Serveurs')}</h3>
          <p className="publication-etape">
            {t('Les serveurs déjà ouverts gardent l’ancienne version. Redémarre-les en douceur : plus aucun joueur n’y est envoyé, et ceux qui y jouent ont 10 min avant la fermeture.')}
          </p>
          {erreur && <p className="erreur-texte">{erreur}</p>}
          <div className="modale-actions">
            <button className="bouton" disabled={enCours} onClick={() => onFini(false)}>
              {t('Plus tard')}
            </button>
            <button className="bouton principal" disabled={enCours} onClick={() => void redemarrer()}>
              <ISync width={13} height={13} className={enCours ? 'tourne' : undefined} /> {t('Redémarrer les serveurs')}
            </button>
          </div>
        </div>
      </div>
    );

  const verifs = verifications(etat);
  const toutBon = verifs?.every((v) => v.etat === 'ok');
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !enCours && onFermer()}>
      <div className="modale publication" role="dialog" aria-labelledby="titre-publication">
        <h2 id="titre-publication">{t('Publier sur Roblox')}</h2>
        <h3>{t('1 · Vérification')}</h3>
        <ul className="publication-verifs">
          {verifs ? (
            verifs.map((v) => (
              <li key={v.texte} className={v.etat}>
                <span className="publication-point">{v.etat === 'ok' ? <ICoche width={11} height={11} strokeWidth={3} /> : v.etat === 'non' ? '!' : '…'}</span>
                {v.texte}
              </li>
            ))
          ) : (
            <li className="attente">{t('Lecture de la synchro…')}</li>
          )}
        </ul>
        <ControlePublication projet={projet.chemin} onConfie={onFermer} />
        <h3>{t('2 · Dans Roblox Studio')}</h3>
        <p className="publication-etape">
          {t('Menu')} <strong>{t('Fichier → Publier sur Roblox')}</strong> {t('(Alt+P). La map et le code présents dans Studio partent ensemble.')}
        </p>
        <h3>{t('3 · Ici')}</h3>
        <input
          type="text"
          placeholder={t('Ce qui change (facultatif) : ex. « boutique + nouvel arc »')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={90}
        />
        {verifs && !toutBon && <p className="restauration-alerte">{t('Tout n’est pas vert : vérifie que Studio a bien le dernier code avant de publier.')}</p>}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          <button className="bouton" disabled={enCours} onClick={onFermer}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={enCours} onClick={() => void confirmer()}>
            <IPlume width={13} height={13} /> {t('J’ai publié')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Avant / après d'un fichier dans une version (éditeur Monaco côte à côte, lecture seule). */
function FenetreComparaison({ projet, version, chemin, onFermer }: { projet: Projet; version: VersionProjet; chemin: string; onFermer: () => void }) {
  const zone = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<string | null>(t('Lecture…'));
  const [absent, setAbsent] = useState<{ avant: boolean; apres: boolean }>({ avant: false, apres: false });

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);

  useEffect(() => {
    let vivant = true;
    let nettoyer = () => {};
    void api
      .contenuVersion(projet.chemin, version.id, chemin)
      .then((c) => {
        if (!vivant || !zone.current) return;
        if (c.binaire) return setMessage(t('Fichier binaire : pas d’aperçu du contenu.'));
        setMessage(null);
        setAbsent({ avant: c.avant === null, apres: c.apres === null });
        const lang = langage(chemin);
        const avant = monaco.editor.createModel(c.avant ?? '', lang);
        const apres = monaco.editor.createModel(c.apres ?? '', lang);
        const ed = monaco.editor.createDiffEditor(zone.current, {
          readOnly: true,
          originalEditable: false,
          automaticLayout: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontSize: 12.5,
          theme: 'logiciel',
        });
        ed.setModel({ original: avant, modified: apres });
        nettoyer = () => {
          ed.dispose();
          avant.dispose();
          apres.dispose();
        };
      })
      .catch((e) => vivant && setMessage(sansPrefixe(e)));
    return () => {
      vivant = false;
      nettoyer();
    };
  }, [projet.chemin, version.id, chemin]);

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div className="modale comparaison" role="dialog" aria-label={t('Avant / après : {chemin}', { chemin })}>
        <div className="comparaison-entete">
          <div>
            <h2>{chemin.split('/').pop()}</h2>
            <span className="aide">
              {chemin} · {version.titre}
            </span>
          </div>
          <button className="bouton-icone" onClick={onFermer} title={t('Fermer (Échap)')}>
            <IX width={15} height={15} />
          </button>
        </div>
        <div className="comparaison-legende">
          <span>
            {t('Avant')}
            {absent.avant && ` · ${t('le fichier n’existait pas')}`}
          </span>
          <span>
            {t('Après')}
            {absent.apres && ` · ${t('fichier supprimé')}`}
          </span>
        </div>
        <div className="comparaison-cadre">
          <div className="comparaison-zone" ref={zone} />
          {message && <p className="aide comparaison-message">{message}</p>}
        </div>
      </div>
    </div>
  );
}
