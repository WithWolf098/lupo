// Panneau Roblox → « Mes jeux reliés » : ce jeu entre dans la liste de mes jeux qui se donnent des bonus
// (ami dans le serveur, badge « a joué N min » dans un des jeux), badge du jeu, et branchement par un agent.
import { useEffect, useState } from 'react';
import type { EtatJeuxRelies, Projet } from '../shared/api';
import { api } from './api';
import { BoutonConfier } from './BoutonConfier';
import { confierA } from './demandesAgent';
import { t } from './i18n';

const sansPrefixe = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function JeuxRelies({ projet, onAller }: { projet: Projet; onAller?: () => void }) {
  const [etat, setEtat] = useState<EtatJeuxRelies | null>(null);
  const [lien, setLien] = useState('');
  const [changerBadge, setChangerBadge] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    void api.etatJeuxRelies(projet.chemin).then(setEtat);
  }, [projet.chemin]);

  async function faire(action: () => Promise<EtatJeuxRelies>) {
    setErreur(null);
    setOccupe(true);
    try {
      setEtat(await action());
      return true;
    } catch (e) {
      setErreur(sansPrefixe(e));
      return false;
    } finally {
      setOccupe(false);
    }
  }

  if (!etat) return null;
  const regle = t('+{a} % avec un ami dans le serveur, +{b} % pour toujours après {m} min dans un de tes jeux reliés.', {
    a: etat.bonusAmi,
    b: etat.bonusJeux,
    m: etat.minutes,
  });
  const lienCreer = etat.universeId ? `https://create.roblox.com/dashboard/creations/experiences/${etat.universeId}/associated-items?activeTab=Badge` : undefined;
  const consigne =
    `Branche « Mes jeux reliés » dans ce jeu avec le skill lupo:jeux-relies (Lupo a déjà mis le code et la liste dans le projet) : ` +
    `bonus ami +${etat.bonusAmi} % et bonus des jeux +${etat.bonusJeux} % (badge après ${etat.minutes} min cumulées), qui s'additionnent, appliqués aux gains d'argent ; ` +
    `un bouton « My games » qui ouvre la liste de mes jeux (icône, nom, bouton pour y aller) et montre le bonus actuel. Vérifie ensuite.`;

  return (
    <section className="jeu-roblox-carte jeux-relies">
      <div className="jeu-roblox-entete">
        <h3>{t('Mes jeux reliés')}</h3>
        <input
          type="checkbox"
          className="interrupteur"
          checked={etat.relie}
          disabled={occupe || (!etat.relie && !etat.typescript)}
          title={etat.relie ? t('Retirer ce jeu de mes jeux reliés') : t('Ajouter ce jeu à mes jeux reliés')}
          onChange={(e) => void faire(() => api.definirJeuRelie(projet.chemin, e.target.checked))}
        />
      </div>
      <p className="jeu-roblox-note">{regle}</p>
      {!etat.typescript && !etat.relie && <p className="jeu-roblox-note erreur">{t('Seulement pour les projets en TypeScript.')}</p>}

      {etat.relie && (
        <>
          {etat.badge && !changerBadge ? (
            <div className="jeu-roblox-entete">
              <p className="jeu-roblox-note">
                {t('Badge « {m} min » :', { m: etat.minutes })} <strong>{etat.badgeNom ?? etat.badge}</strong>
              </p>
              <button className="bouton-lien" disabled={occupe} onClick={() => setChangerBadge(true)}>
                {t('Changer')}
              </button>
            </div>
          ) : (
            <>
              <p className="jeu-roblox-note attention" title={t('Crée un badge pour ce jeu dans Creator Hub (5 gratuits par jour), puis colle son lien ici. Sans badge, ce jeu ne donne pas le bonus.')}>
                {t('Il manque le badge « {m} min » de ce jeu.', { m: etat.minutes })}{' '}
                {lienCreer && (
                  <a href={lienCreer} target="_blank" rel="noreferrer">
                    {t('Créer le badge')}
                  </a>
                )}
              </p>
              <div className="jeux-relies-ligne">
                <input
                  type="text"
                  placeholder="https://www.roblox.com/badges/123456789/…"
                  value={lien}
                  onChange={(e) => setLien(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && lien.trim() && !occupe && void enregistrerBadge()}
                />
                <button className="bouton principal" disabled={!lien.trim() || occupe} onClick={() => void enregistrerBadge()}>
                  {t('Enregistrer')}
                </button>
              </div>
            </>
          )}

          <ul className="jeux-relies-liste">
            {etat.jeux.map((j) => (
              <li key={j.projet} className={j.actuel ? 'actuel' : ''}>
                <span className="jeux-relies-nom">
                  {j.nom}
                  {j.actuel && <em>{t('ce jeu')}</em>}
                </span>
                {!j.placeId ? (
                  <span className="jeux-relies-etat attention" title={t('Ce projet n’est pas relié à son jeu Roblox : il n’est pas dans la liste.')}>
                    {t('pas relié')}
                  </span>
                ) : j.badge ? (
                  <span className="jeux-relies-etat ok">{t('badge prêt')}</span>
                ) : (
                  <span className="jeux-relies-etat attention" title={t('Ce jeu est dans la liste, mais il ne donne pas encore le bonus : il lui faut son badge.')}>
                    {t('sans badge')}
                  </span>
                )}
              </li>
            ))}
          </ul>

          <BoutonConfier
            projet={projet.chemin}
            disabled={!etat.codePresent}
            title={t('Un agent branche le bonus sur les gains et dessine la fenêtre « My games ».')}
            onConfier={(dest) => {
              confierA(projet.chemin, consigne, dest);
              onAller?.();
            }}
          >
            {t('Brancher dans le jeu')}
          </BoutonConfier>
          <p className="jeu-roblox-note" title={t('Lupo met la liste à jour dans tous tes jeux reliés. Publie chaque jeu pour que les bonus et la téléportation marchent en ligne.')}>
            {t('Publie chaque jeu relié pour que ça marche en ligne.')}
          </p>
        </>
      )}
      {erreur && <p className="jeu-roblox-note erreur">{erreur}</p>}
    </section>
  );

  async function enregistrerBadge() {
    if (await faire(() => api.definirBadgeJeuRelie(projet.chemin, lien))) {
      setLien('');
      setChangerBadge(false);
    }
  }
}
