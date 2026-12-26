import { useEffect, useState } from 'react';
import type { Equipe, MembreEquipe } from '../shared/api';
import type { Agent } from './agents';
import { ICrayon, IEquipe, IPlus, IX } from './icones';
import { t } from './i18n';

const nouvelId = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Une équipe à partir des agents ouverts (leurs rôles). */
export function equipeDesAgents(agents: Agent[]): Equipe {
  return { id: nouvelId(), nom: '', membres: agents.filter((a) => !a.fournisseur).map((a): MembreEquipe => (a.role ? { role: { ...a.role } } : {})) };
}

export const equipeVide = (): Equipe => ({ id: nouvelId(), nom: '', membres: [{}, {}] });

/** Résumé d'une équipe : « Gameplay, Interface, Claude ». */
export function resumeEquipe(e: Equipe): string {
  return e.membres.map((m) => m.role?.nom || 'Claude').join(', ');
}

/** Section « Équipes » du menu ➕ : lancer une équipe enregistrée, plusieurs Claude, ou en créer une. */
export function MenuEquipes({
  equipes,
  onLancer,
  onPlusieurs,
  onEditer,
  onNouvelle,
  onDepuisAgents,
}: {
  equipes: Equipe[] | null;
  onLancer: (e: Equipe) => void;
  onPlusieurs: (n: number) => void;
  onEditer: (e: Equipe) => void;
  onNouvelle: () => void;
  onDepuisAgents: () => void;
}) {
  return (
    <>
      <div className="plusieurs-agents">
        <span>{t('Plusieurs Claude')}</span>
        {[2, 3, 4].map((n) => (
          <button key={n} title={t('Ajouter {n} agents Claude', { n })} onClick={() => onPlusieurs(n)}>
            +{n}
          </button>
        ))}
      </div>
      <div className="menu-ouvrir-trait" />
      <div className="menu-agents-titre">{t('Équipes (lancées en un clic)')}</div>
      {equipes === null && <div className="menu-ouvrir-vide">{t('Chargement…')}</div>}
      {equipes?.length === 0 && <div className="menu-ouvrir-vide">{t('Aucune équipe enregistrée.')}</div>}
      {equipes?.map((e) => (
        <div key={e.id} className="ligne-equipe">
          <button className="menu-agents-ligne" title={t('Lancer : {resume}', { resume: resumeEquipe(e) })} onClick={() => onLancer(e)}>
            <IEquipe width={15} height={15} />
            <span className="ligne-equipe-texte">
              <span>{e.nom}</span>
              <small>{resumeEquipe(e)}</small>
            </span>
          </button>
          <button className="bouton-icone" title={t('Modifier l’équipe')} onClick={() => onEditer(e)}>
            <ICrayon width={13} height={13} />
          </button>
        </div>
      ))}
      <button className="menu-agents-ligne secondaire" onClick={onNouvelle}>
        <IPlus width={14} height={14} />
        <span>{t('Nouvelle équipe…')}</span>
      </button>
      <button className="menu-agents-ligne secondaire" onClick={onDepuisAgents}>
        <IEquipe width={14} height={14} />
        <span>{t('Enregistrer les agents ouverts…')}</span>
      </button>
    </>
  );
}

/** Fenêtre de création / modification d'une équipe. `existe` : l'équipe est déjà enregistrée (bouton Supprimer). */
export function FenetreEquipe({
  depart,
  existe,
  onAnnuler,
  onEnregistrer,
  onSupprimer,
}: {
  depart: Equipe;
  existe: boolean;
  onAnnuler: () => void;
  onEnregistrer: (e: Equipe) => Promise<void>;
  onSupprimer: () => Promise<void>;
}) {
  const [nom, setNom] = useState(depart.nom);
  const [membres, setMembres] = useState<MembreEquipe[]>(depart.membres.length ? depart.membres : [{}]);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !enCours && onAnnuler();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [enCours, onAnnuler]);

  const changer = (i: number, m: MembreEquipe) => setMembres((l) => l.map((x, j) => (j === i ? m : x)));

  async function agir(f: () => Promise<void>) {
    setEnCours(true);
    setErreur('');
    try {
      await f();
    } catch (e) {
      setErreur((e as Error).message);
      setEnCours(false);
    }
  }

  function enregistrer() {
    if (!nom.trim()) return setErreur(t('Donne un nom à l’équipe.'));
    if (!membres.length) return setErreur(t('Ajoute au moins un membre.'));
    const propres = membres.map((m): MembreEquipe => {
      const n = m.role?.nom?.trim() ?? '';
      const c = m.role?.consigne?.trim() ?? '';
      return n || c ? { role: { nom: n || 'Agent', ...(c ? { consigne: c } : {}) } } : {};
    });
    void agir(() => onEnregistrer({ id: depart.id, nom: nom.trim(), membres: propres }));
  }

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !enCours && onAnnuler()}>
      <div className="modale fenetre-equipe" role="dialog" aria-labelledby="titre-equipe">
        <h2 id="titre-equipe">{existe ? t('Modifier l’équipe') : t('Nouvelle équipe')}</h2>
        <label className="champ">
          <span>{t('Nom')}</span>
          <input autoFocus value={nom} maxLength={60} placeholder={t('ex. Gameplay + Interface')} onChange={(e) => setNom(e.target.value)} />
        </label>
        <h3>{t('Membres ({n})', { n: membres.length })}</h3>
        <p className="aide">{t('Chaque Claude reçoit son rôle au début de sa conversation, avec la liste des autres agents de l’équipe.')}</p>
        <div className="membres-equipe">
          {membres.map((m, i) => (
            <div key={i} className="membre-equipe">
              <div className="membre-ligne">
                <span className="membre-num">#{i + 1}</span>
                <input
                  value={m.role?.nom ?? ''}
                  maxLength={40}
                  placeholder={t('Rôle (ex. Gameplay)')}
                  onChange={(e) => changer(i, { role: { ...m.role, nom: e.target.value } })}
                />
                <button
                  className="bouton-icone"
                  title={t('Retirer ce membre')}
                  disabled={membres.length <= 1}
                  onClick={() => setMembres((l) => l.filter((_, j) => j !== i))}
                >
                  <IX width={13} height={13} />
                </button>
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={m.role?.consigne ?? ''}
                placeholder={t('Ce que fait cet agent, ce qu’il ne doit pas toucher… (facultatif)')}
                onChange={(e) => changer(i, { role: { nom: m.role?.nom ?? '', consigne: e.target.value } })}
              />
            </div>
          ))}
        </div>
        <button className="bouton-pilule ajouter-membre" disabled={membres.length >= 12} onClick={() => setMembres((l) => [...l, {}])}>
          <IPlus width={12} height={12} /> {t('Ajouter un membre')}
        </button>
        {erreur && <div className="jointe-erreur">{erreur}</div>}
        <div className="modale-actions">
          {existe && (
            <button className="bouton danger" disabled={enCours} onClick={() => void agir(onSupprimer)}>
              {t('Supprimer l’équipe')}
            </button>
          )}
          <span className="pousse" />
          <button className="bouton" disabled={enCours} onClick={onAnnuler}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={enCours} onClick={enregistrer}>
            {t('Enregistrer')}
          </button>
        </div>
      </div>
    </div>
  );
}
