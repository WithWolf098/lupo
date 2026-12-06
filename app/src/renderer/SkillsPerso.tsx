import { useEffect, useState } from 'react';
import type { InfoSkill, PropositionSkill, Recette } from '../shared/api';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { IAmpoule, ISync, IX } from './icones';

/** Skills perso (communs à tous les projets), tenus à jour. */
export function useSkillsPerso(): InfoSkill[] {
  const [liste, setListe] = useState<InfoSkill[]>([]);
  useEffect(() => {
    const charger = () =>
      void api
        .listerSkills()
        .then((l) => setListe(l.filter((s) => s.perso)))
        .catch(() => setListe([]));
    charger();
    return api.surSkills(charger);
  }, []);
  return liste;
}

/**
 * Fenêtre « En faire un skill » : Sonnet écrit le SKILL.md d'une recette (ou on rouvre un skill perso),
 * l'utilisateur relit / corrige, puis le garde pour ses agents.
 */
export function FenetreSkill({ projet, recette, skill, onFermer }: { projet?: string; recette?: Recette; skill?: string; onFermer: () => void }) {
  const [p, setP] = useState<PropositionSkill | null>(null);
  const [ecriture, setEcriture] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  async function ecrire() {
    if (!projet || !recette) return;
    setEcriture(true);
    setErreur('');
    try {
      setP(await api.ecrireSkillRecette(projet, recette.id));
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEcriture(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: lu ou écrit une seule fois à l’ouverture
  useEffect(() => {
    if (skill) {
      api
        .lireSkillPerso(skill)
        .then(setP)
        .catch((e) => setErreur(messageErreur(e)));
    } else void ecrire();
  }, [skill]);

  function fermer() {
    if (envoi) return;
    if (ecriture) void api.arreterSkillRecette();
    onFermer();
  }
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && fermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  });

  async function garder() {
    if (!p) return;
    setEnvoi(true);
    setErreur('');
    try {
      await api.garderSkillPerso(p);
      onFermer();
    } catch (e) {
      setErreur(messageErreur(e));
      setEnvoi(false);
    }
  }

  const peutReecrire = !!projet && !!recette;
  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && fermer()}>
      <div className="modale fenetre-skill" role="dialog" aria-labelledby="titre-skill">
        <div className="creer-tete">
          <h2 id="titre-skill">
            <IAmpoule width={16} height={16} /> {p?.id || skill ? t('Skill perso') : t('En faire un skill')}
          </h2>
          <button className="bouton-icone" onClick={fermer} title={t('Fermer')}>
            <IX width={15} height={15} />
          </button>
        </div>
        <p className="aide">
          {t('Une fiche que tes agents lisent quand la demande correspond : ils refont ce genre d’asset comme tu l’aimes, dans tous tes jeux.')}{' '}
          <span title={t('Gardé sur ce PC (dossier de Lupo), jamais dans tes projets.')}>{t('Reste sur ce PC.')}</span>
        </p>
        {ecriture ? (
          <p className="recette-prepare">✻ {t('Sonnet écrit le skill… (30 s à 1 min)')}</p>
        ) : p ? (
          <>
            <label className="champ">
              <span>{t('Nom')}</span>
              <input type="text" value={p.titre} maxLength={60} onChange={(e) => setP({ ...p, titre: e.target.value })} />
            </label>
            <label className="champ">
              <span>{t('Contenu')}</span>
              <textarea className="skill-contenu" rows={16} spellCheck={false} value={p.contenu} onChange={(e) => setP({ ...p, contenu: e.target.value })} />
            </label>
            <span className="aide">{t('Garde l’en-tête entre les lignes « --- » : sa « description » dit aux agents quand lire le skill.')}</span>
          </>
        ) : null}
        {erreur && <p className="erreur-texte">{erreur}</p>}
        <div className="modale-actions">
          {peutReecrire && !ecriture && (
            <button className="bouton" onClick={() => void ecrire()} disabled={envoi} title={t('Sonnet réécrit le skill depuis la recette et ses exemples')}>
              <ISync width={12} height={12} /> {t('Réécrire')}
            </button>
          )}
          <span className="espace-flex" />
          <button className="bouton" onClick={fermer} disabled={envoi}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={!p || ecriture || envoi || !p.titre.trim() || !p.contenu.trim()} onClick={() => void garder()}>
            <IAmpoule width={13} height={13} /> {envoi ? t('Enregistrement…') : t('Garder le skill')}
          </button>
        </div>
      </div>
    </div>
  );
}
