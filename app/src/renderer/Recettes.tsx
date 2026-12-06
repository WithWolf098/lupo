import { useEffect, useState, type ReactNode } from 'react';
import type { OutilCreation, Recette } from '../shared/api';
import { NOMS_OUTILS_RECETTE, SUJET } from '../shared/recettes';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { IAmpoule, ICoche, ICorbeille, ICrayon, ICube, IEtincelle, IImage, ILivre, IMusique, IOeil, ISon, IX } from './icones';
import { FenetreSkill, useSkillsPerso } from './SkillsPerso';

const NOMS_SERVICES: Record<string, string> = {
  openai: 'OpenAI Images',
  gemini: 'Google Gemini',
  chatgpt: 'ChatGPT',
  meshy: 'Meshy',
  blender: 'Blender',
};

export function iconeOutil(o: OutilCreation, taille: number): ReactNode {
  const p = { width: taille, height: taille };
  if (o === 'modele') return <ICube {...p} />;
  if (o === 'bruitage') return <ISon {...p} />;
  if (o === 'musique') return <IMusique {...p} />;
  if (o === 'icone') return <IEtincelle {...p} />;
  return <IImage {...p} />;
}

/** Recettes (communes à tous les projets), tenues à jour. */
export function useRecettes(): Recette[] | null {
  const [liste, setListe] = useState<Recette[] | null>(null);
  useEffect(() => {
    const charger = () =>
      void api
        .listerRecettes()
        .then(setListe)
        .catch(() => setListe([]));
    charger();
    return api.surRecettes(charger);
  }, []);
  return liste;
}

/** Consigne avec {sujet} mis en évidence. */
export function ConsigneRecette({ prompt }: { prompt: string }) {
  const morceaux = prompt.split(SUJET);
  return (
    <>
      {morceaux.map((m, i) => (
        <span key={i}>
          {m}
          {i < morceaux.length - 1 && <mark className="sujet-recette">{t('sujet')}</mark>}
        </span>
      ))}
    </>
  );
}

function ImageRecette({ r }: { r: Recette }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!r.exemple?.image) return;
    let vivant = true;
    void api
      .imageRecette(r.id)
      .then((u) => vivant && setUrl(u))
      .catch(() => {});
    return () => {
      vivant = false;
    };
  }, [r.id, r.exemple?.image]);
  return url ? <img src={url} alt="" draggable={false} /> : <span className="vignette-icone">{iconeOutil(r.outil, 28)}</span>;
}

/** Sous-onglet « Recettes » de l'onglet Assets : utiliser, renommer, modifier, supprimer, voir l'exemple. */
export function ListeRecettes({ projet, onUtiliser, onVoirAsset }: { projet: string; onUtiliser: (r: Recette) => void; onVoirAsset: (id: string) => void }) {
  const liste = useRecettes();
  const [edition, setEdition] = useState<{ id: string; nom: string; prompt: string } | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const [fenetreSkill, setFenetreSkill] = useState<{ recette: Recette; skill?: string } | null>(null);
  const skills = useSkillsPerso();
  const memeProjet = (r: Recette) => !!r.exemple && r.exemple.projet.replace(/[\\/]+$/, '').toLowerCase() === projet.replace(/[\\/]+$/, '').toLowerCase();

  async function enregistrer() {
    if (!edition) return;
    setErreur('');
    try {
      await api.modifierRecette(edition.id, { nom: edition.nom, prompt: edition.prompt });
      setEdition(null);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  if (liste && !liste.length)
    return (
      <div className="assets-vide">
        <ILivre width={40} height={40} />
        <strong>{t('Aucune recette pour l’instant')}</strong>
        <p>
          {t('Sur un asset validé qui te plaît, clique « Garder la recette » : sa consigne devient un modèle que tu réutilises dans tous tes jeux.')}{' '}
          <b>{t('Seul le sujet change')}</b> ({t('une épée, un bouclier…')}) ; {t('la direction artistique du jeu est ajoutée à chaque fois.')}
        </p>
      </div>
    );

  return (
    <div className="recettes-grille">
      {erreur && <p className="aide erreur">{erreur}</p>}
      {fenetreSkill && <FenetreSkill projet={projet} recette={fenetreSkill.recette} skill={fenetreSkill.skill} onFermer={() => setFenetreSkill(null)} />}
      {(liste ?? []).map((r) => {
        const edite = edition?.id === r.id ? edition : null;
        const skill = skills.find((s) => s.recette === r.id);
        return (
          <div key={r.id} className="carte-recette" onMouseLeave={() => aSupprimer === r.id && setASupprimer(null)}>
            <span className="carte-recette-image">
              <ImageRecette r={r} />
            </span>
            <div className="carte-recette-texte">
              {edite ? (
                <>
                  <input type="text" value={edite.nom} maxLength={60} onChange={(e) => setEdition({ ...edite, nom: e.target.value })} aria-label={t('Nom')} />
                  <textarea rows={4} value={edite.prompt} onChange={(e) => setEdition({ ...edite, prompt: e.target.value })} aria-label={t('Consigne')} />
                  <span className="aide">{t('{sujet} = ce qui change à chaque fois.')}</span>
                  <div className="actions">
                    <button className="bouton" onClick={() => setEdition(null)}>
                      {t('Annuler')}
                    </button>
                    <button className="bouton principal" disabled={!edite.prompt.trim()} onClick={() => void enregistrer()}>
                      {t('Enregistrer')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <strong className="carte-recette-nom" title={r.nom}>
                    {r.nom}
                  </strong>
                  <span className="attenue carte-recette-infos">
                    {t(NOMS_OUTILS_RECETTE[r.outil])}
                    {r.service ? ` · ${NOMS_SERVICES[r.service] ?? r.service}` : ''}
                    {r.utilisations ? ` · ${t('utilisée {n} fois', { n: r.utilisations })}` : ''}
                    {r.exemple && !memeProjet(r) ? ` · ${t('venue de {projet}', { projet: r.exemple.nomProjet })}` : ''}
                  </span>
                  <p className="carte-recette-consigne" title={r.prompt}>
                    <ConsigneRecette prompt={r.prompt} />
                  </p>
                  <div className="actions">
                    <button
                      className="bouton principal"
                      onClick={() => onUtiliser(r)}
                      title={t('Ouvre « Créer » avec cette recette : tu n’écris que le sujet')}
                    >
                      <IEtincelle width={12} height={12} /> {t('Utiliser')}
                    </button>
                    <button
                      className="bouton"
                      onClick={() => setEdition({ id: r.id, nom: r.nom, prompt: r.prompt })}
                      title={t('Renommer ou changer la consigne')}
                    >
                      <ICrayon width={12} height={12} /> {t('Modifier')}
                    </button>
                    <button
                      className="bouton"
                      onClick={() => setFenetreSkill({ recette: r, skill: skill?.id })}
                      title={
                        skill
                          ? t('Relire ou réécrire le skill « {nom} »', { nom: skill.titre })
                          : t('Sonnet en écrit un skill : tes agents refont ce genre d’asset comme tu l’aimes')
                      }
                    >
                      {skill ? <ICoche width={12} height={12} /> : <IAmpoule width={12} height={12} />} {skill ? t('Skill') : t('En faire un skill')}
                    </button>
                    {memeProjet(r) && (
                      <button className="bouton" onClick={() => onVoirAsset(r.exemple!.asset)} title={t('Ouvre l’asset d’où vient la recette')}>
                        <IOeil width={12} height={12} /> {t('Voir l’exemple')}
                      </button>
                    )}
                    <button
                      className={`bouton ${aSupprimer === r.id ? 'danger' : ''}`}
                      onClick={() => {
                        if (aSupprimer !== r.id) return setASupprimer(r.id);
                        setASupprimer(null);
                        api.supprimerRecette(r.id).catch((e: Error) => setErreur(e.message));
                      }}
                      title={t('Supprime la recette (les assets faits avec restent)')}
                      aria-label={t('Supprimer')}
                    >
                      <ICorbeille width={12} height={12} /> {aSupprimer === r.id && t('Confirmer')}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** « Garder la recette » : Haiku propose un nom et la consigne avec {sujet} ; l'utilisateur corrige puis garde. */
export function FenetreGarderRecette({
  projet,
  asset,
  revision,
  onFermer,
  onGardee,
}: {
  projet: string;
  asset: string;
  revision: number;
  onFermer: () => void;
  onGardee: (r: Recette) => void;
}) {
  const [nom, setNom] = useState('');
  const [prompt, setPrompt] = useState('');
  const [outil, setOutil] = useState<OutilCreation | null>(null);
  const [prepare, setPrepare] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let vivant = true;
    void api
      .preparerRecette(projet, asset, revision)
      .then((p) => {
        if (!vivant) return;
        setNom(p.nom);
        setPrompt(p.prompt);
        setOutil(p.outil);
      })
      .catch((e) => vivant && setErreur(messageErreur(e)))
      .finally(() => vivant && setPrepare(false));
    return () => {
      vivant = false;
    };
  }, [projet, asset, revision]);
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !envoi && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [envoi, onFermer]);

  async function garder() {
    setEnvoi(true);
    setErreur('');
    try {
      onGardee(await api.garderRecette(projet, asset, revision, { nom, prompt }));
    } catch (e) {
      setErreur(messageErreur(e));
      setEnvoi(false);
    }
  }

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !envoi && onFermer()}>
      <div className="modale fenetre-recette" role="dialog" aria-labelledby="titre-recette">
        <div className="creer-tete">
          <h2 id="titre-recette">
            <ILivre width={16} height={16} /> {t('Garder la recette')}
          </h2>
          <button className="bouton-icone" onClick={onFermer} title={t('Fermer')}>
            <IX width={15} height={15} />
          </button>
        </div>
        <p className="aide">
          {t('La consigne de cet asset devient un modèle pour tous tes jeux.')}
          {outil ? ` ${t('Type : {type}.', { type: t(NOMS_OUTILS_RECETTE[outil]) })}` : ''}
        </p>
        {prepare ? (
          <p className="recette-prepare">✻ {t('Lupo prépare la recette…')}</p>
        ) : (
          <>
            <label className="champ">
              <span>{t('Nom')}</span>
              <input type="text" value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} />
            </label>
            <label className="champ">
              <span>{t('Consigne')}</span>
              <textarea rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            </label>
            <span className="aide">
              {t('{sujet} = ce qui change à chaque fois (l’objet, le personnage…). La direction artistique du jeu est ajoutée au moment de l’utilisation.')}
              {prompt && !prompt.includes(SUJET) && ` ${t('Sans {sujet}, le sujet sera écrit devant la consigne.')}`}
            </span>
          </>
        )}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          <button className="bouton" onClick={onFermer} disabled={envoi}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={prepare || envoi || !prompt.trim()} onClick={() => void garder()}>
            <ILivre width={13} height={13} /> {envoi ? t('Enregistrement…') : t('Garder la recette')}
          </button>
        </div>
      </div>
    </div>
  );
}
