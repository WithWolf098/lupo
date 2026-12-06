import { useEffect, useState } from 'react';
import type { InfosPlaces, PlaceDuJeuProjet, Projet, PublicationPlace } from '../shared/api';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { IPlus } from './icones';

/**
 * Bloc « Places » du panneau Roblox : un jeu peut avoir plusieurs places (lobby, niveaux…), chacune avec sa
 * map et son code (`src/places/<Nom>`) ; `src/server`, `src/client`, `src/shared` vont dans toutes.
 */
export function PlacesProjet({ projet, jeuRelie, onChange }: { projet: Projet; jeuRelie: boolean; onChange?: (i: InfosPlaces) => void }) {
  const [infos, setInfosBrut] = useState<InfosPlaces | null>(null);
  const [duJeu, setDuJeu] = useState<PlaceDuJeuProjet[] | null>(null);
  const setInfos = (i: InfosPlaces) => {
    setInfosBrut(i);
    onChange?.(i);
  };
  const [nomActuelle, setNomActuelle] = useState('Lobby');
  const [nouvelle, setNouvelle] = useState('');
  const [aRelier, setARelier] = useState<string | null>(null);
  const [lien, setLien] = useState('');
  const [travail, setTravail] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [acces, setAcces] = useState<{ public: boolean; actif: boolean } | null>(null);
  const [publications, setPublications] = useState<Record<string, PublicationPlace>>({});
  const plusieurs = (infos?.places?.length ?? 0) > 1;
  const numeros = (infos?.places ?? []).map((p) => p.placeId).join(',');

  // Places jamais publiées (map et code absents du jeu en ligne). Revérifié quand on revient dans Lupo (après Studio).
  useEffect(() => {
    if (!plusieurs) return setPublications({});
    const verifier = () =>
      void api
        .publicationsPlaces(projet.chemin)
        .then(setPublications)
        .catch(() => {});
    verifier();
    window.addEventListener('focus', verifier);
    return () => window.removeEventListener('focus', verifier);
  }, [projet.chemin, plusieurs, numeros]);

  // Jeu privé : Roblox bloque la téléportation entre ses places. Revérifié quand on revient dans Lupo (Creator Hub).
  useEffect(() => {
    if (!jeuRelie || !plusieurs) return setAcces(null);
    const verifier = () =>
      void api
        .accesJeu(projet.chemin)
        .then(setAcces)
        .catch(() => {});
    verifier();
    window.addEventListener('focus', verifier);
    return () => window.removeEventListener('focus', verifier);
  }, [projet.chemin, jeuRelie, plusieurs]);

  useEffect(() => {
    const charger = () =>
      void api
        .infosPlaces(projet.chemin)
        .then(setInfos)
        .catch(() => {});
    charger();
    // La liste change aussi quand une place est choisie pour un Studio (menu Synchro).
    return api.surFichiersChanges(
      (chemins) => chemins.some((c) => /listePlaces\.json$/i.test(c) && c.toLowerCase().startsWith(projet.chemin.toLowerCase())) && charger(),
    );
  }, [projet.chemin]);

  async function faire(action: () => Promise<InfosPlaces>, apres?: () => void) {
    setErreur(null);
    setTravail(true);
    try {
      setInfos(await action());
      apres?.();
      if (duJeu) setDuJeu(await api.placesDuJeu(projet.chemin).catch(() => duJeu));
    } catch (e) {
      setErreur(messageErreur(e));
    }
    setTravail(false);
  }

  async function chercher() {
    setErreur(null);
    setTravail(true);
    try {
      setDuJeu(await api.placesDuJeu(projet.chemin));
    } catch (e) {
      setErreur(messageErreur(e));
    }
    setTravail(false);
  }

  if (!infos) return null;
  const nomValide = (n: string) => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(n.trim());

  if (!infos.typescript) {
    return (
      <section className="jeu-roblox-carte">
        <h3>{t('Places')}</h3>
        <p className="jeu-roblox-note">{t('Plusieurs places (lobby, niveaux…) : seulement pour les projets en TypeScript.')}</p>
      </section>
    );
  }

  if (!infos.places) {
    return (
      <section className="jeu-roblox-carte">
        <h3>{t('Places')}</h3>
        <p className="jeu-roblox-note">
          {t('Ce jeu a')} <strong>{t('une seule place')}</strong>.{' '}
          {t(
            'Un jeu Roblox peut en avoir plusieurs (un lobby, des niveaux…), chacune avec sa map, et les joueurs passent de l’une à l’autre par téléportation. Le code actuel deviendra le code commun à toutes les places.',
          )}
        </p>
        <label className="champ petit">
          <span>{t('Nom de cette place')}</span>
          <input value={nomActuelle} onChange={(e) => setNomActuelle(e.target.value)} placeholder="Lobby" />
        </label>
        <button
          className="bouton principal"
          disabled={travail || !nomValide(nomActuelle)}
          onClick={() => void faire(() => api.activerPlaces(projet.chemin, nomActuelle.trim()))}
        >
          {t('Passer à plusieurs places')}
        </button>
        {erreur && <p className="jeu-roblox-note erreur">{erreur}</p>}
      </section>
    );
  }

  return (
    <section className="jeu-roblox-carte">
      <h3>{t('Places')}</h3>
      {acces && (!acces.public || !acces.actif) && (
        <p
          className="jeu-roblox-note attention"
          title={t(
            'Roblox refuse de téléporter vers une autre place d’un jeu privé (« place is restricted »), même pour toi. Creator Hub → ton jeu → Paramètres → rends-le public, puis publie chaque place.',
          )}
        >
          ⚠ {t('Jeu privé : la téléportation entre les places est bloquée.')}
        </p>
      )}
      <ul className="liste-places">
        {infos.places.map((p) => (
          <li key={p.nom}>
            <div className="ligne-place">
              <span className="nom-place">{p.nom}</span>
              {p.depart && (
                <span className="badge-depart" title={t('Les joueurs arrivent dans cette place')}>
                  {t('départ')}
                </span>
              )}
              <span
                className={`id-place ${p.placeId === '0' ? 'vide' : ''}`}
                title={
                  publications[p.placeId]?.date
                    ? t('Dernière publication : {date}', { date: new Date(publications[p.placeId].date!).toLocaleString() })
                    : undefined
                }
              >
                {p.placeId === '0' ? t('pas reliée') : t('place {id}', { id: p.placeId })}
              </span>
            </div>
            <div className="actions-place">
              <button className="bouton-lien" disabled={travail} onClick={() => (setARelier(aRelier === p.nom ? null : p.nom), setLien(''))}>
                {p.placeId === '0' ? t('Relier') : t('Changer')}
              </button>
              {!p.depart && (
                <button className="bouton-lien" disabled={travail} onClick={() => void faire(() => api.definirPlaceDepart(projet.chemin, p.nom))}>
                  {t('Départ')}
                </button>
              )}
              {infos.places!.length > 1 && (
                <button
                  className="bouton-lien danger"
                  disabled={travail}
                  onClick={() =>
                    confirm(
                      t('Retirer la place « {nom} » ?\nSon code (src/places/{nom}) sera supprimé du projet. Tu peux le retrouver dans le panneau Versions.', {
                        nom: p.nom,
                      }),
                    ) && void faire(() => api.retirerPlace(projet.chemin, p.nom))
                  }
                >
                  {t('Retirer')}
                </button>
              )}
              {publications[p.placeId]?.publiee === false && (
                <span
                  className="badge-jamais-publiee"
                  title={t(
                    'Personne n’a encore publié cette place : en ligne, elle est vide et la téléportation vers elle échoue. Ouvre-la dans Studio → Fichier → Publier sur Roblox.',
                  )}
                >
                  {t('jamais publiée')}
                </span>
              )}
            </div>
            {aRelier === p.nom && (
              <div className="relier-place">
                <input
                  autoFocus
                  value={lien}
                  placeholder={t('Lien de la place ou son numéro')}
                  onChange={(e) => setLien(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === 'Enter' &&
                    lien.trim() &&
                    void faire(
                      () => api.relierPlace(projet.chemin, p.nom, lien),
                      () => setARelier(null),
                    )
                  }
                />
                <button
                  className="bouton"
                  disabled={travail || !lien.trim()}
                  onClick={() =>
                    void faire(
                      () => api.relierPlace(projet.chemin, p.nom, lien),
                      () => setARelier(null),
                    )
                  }
                >
                  OK
                </button>
                {p.placeId !== '0' && (
                  <button
                    className="bouton"
                    disabled={travail}
                    onClick={() =>
                      void faire(
                        () => api.relierPlace(projet.chemin, p.nom, '0'),
                        () => setARelier(null),
                      )
                    }
                  >
                    {t('Délier')}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="ajouter-place">
        <input
          value={nouvelle}
          placeholder={t('Nouvelle place (ex. Donjon)')}
          onChange={(e) => setNouvelle(e.target.value)}
          onKeyDown={(e) =>
            e.key === 'Enter' &&
            nomValide(nouvelle) &&
            void faire(
              () => api.ajouterPlace(projet.chemin, nouvelle.trim()),
              () => setNouvelle(''),
            )
          }
        />
        <button
          className="bouton"
          disabled={travail || !nomValide(nouvelle)}
          onClick={() =>
            void faire(
              () => api.ajouterPlace(projet.chemin, nouvelle.trim()),
              () => setNouvelle(''),
            )
          }
        >
          <IPlus width={13} height={13} /> {t('Ajouter')}
        </button>
      </div>
      {nouvelle.trim() && !nomValide(nouvelle) && (
        <p className="jeu-roblox-note erreur">{t('Lettres sans accents, chiffres et _ seulement, en commençant par une lettre.')}</p>
      )}

      {jeuRelie && (
        <div className="places-du-jeu">
          <button className="bouton" disabled={travail} onClick={() => void chercher()}>
            {duJeu ? t('Rechercher à nouveau') : t('Chercher les places du jeu sur Roblox')}
          </button>
          {duJeu && (
            <ul>
              {duJeu.map((r) => {
                const libres = infos.places!.filter((p) => p.placeId === '0');
                return (
                  <li key={r.id}>
                    <div className="ligne-place">
                      <span className="nom-place" title={r.nom}>
                        {r.nom}
                      </span>
                      <span className="id-place">{r.id}</span>
                    </div>
                    {r.placeProjet ? (
                      <span className="place-reliee">{t('= place {nom} ✓', { nom: r.placeProjet })}</span>
                    ) : (
                      <div className="actions-place">
                        <button
                          className="bouton-lien"
                          disabled={travail}
                          onClick={() => void faire(() => api.ajouterPlace(projet.chemin, r.suggestion!, r.id))}
                        >
                          {t('Ajouter « {nom} »', { nom: r.suggestion ?? '' })}
                        </button>
                        {libres.map((p) => (
                          <button
                            key={p.nom}
                            className="bouton-lien"
                            disabled={travail}
                            onClick={() => void faire(() => api.relierPlace(projet.chemin, p.nom, r.id))}
                          >
                            {t('Relier à {nom}', { nom: p.nom })}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {erreur && <p className="jeu-roblox-note erreur">{erreur}</p>}
      <p
        className="jeu-roblox-note"
        title={t(
          'La map construite dans un Studio n’existe que dans ce Studio tant qu’elle n’est pas publiée. Publier la place de départ ne publie pas les autres.',
        )}
      >
        {t('Publie')} <strong>{t('chaque place')}</strong> {t('dans son Studio (Fichier → Publier sur Roblox) pour que la téléportation marche en ligne.')}
      </p>
      <p className="jeu-roblox-note">
        {t('Code de chaque place :')} <strong>src/places/&lt;Nom&gt;</strong> {t('; src/server, src/client et src/shared vont dans toutes.')}
        {'\n'}
        {t(
          'Créer une place sur Roblox : Studio → Gestionnaire de ressources (Asset Manager) → Places → clic droit « Add New Place ». Puis « Chercher les places du jeu », ou ouvre-la et choisis sa place dans le menu « Synchro ».',
        )}
      </p>
    </section>
  );
}
