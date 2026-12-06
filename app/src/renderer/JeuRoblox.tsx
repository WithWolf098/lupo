import { useEffect, useState } from 'react';
import type { CarteRoblox, JeuRoblox as Jeu, PlaceProjet, Projet } from '../shared/api';
import { api } from './api';
import { t, langueActuelle } from './i18n';
import { ISync } from './icones';
import { JeuxRelies } from './JeuxRelies';
import { PlacesProjet } from './PlacesProjet';

const date = (iso: string) =>
  new Date(iso).toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Panneau compagnon « Roblox » : jeu relié au projet et map récupérée depuis Roblox. */
export function JeuRoblox({ projet, onAller }: { projet: Projet; onAller?: () => void }) {
  const [jeu, setJeu] = useState<Jeu | null>(null);
  const [carte, setCarte] = useState<CarteRoblox | null>(null);
  const [cle, setCle] = useState(true);
  const [charge, setCharge] = useState(false);
  const [lien, setLien] = useState('');
  const [etape, setEtape] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Projet à plusieurs places : une map par place.
  const [places, setPlaces] = useState<PlaceProjet[] | null>(null);
  const [placeMap, setPlaceMap] = useState<string | undefined>(undefined);
  const placeChoisie = places ? (places.find((p) => p.nom === placeMap) ?? places.find((p) => p.depart) ?? places[0]) : undefined;

  useEffect(() => {
    void api.infosJeuRoblox(projet.chemin, placeChoisie?.nom).then((i) => {
      setJeu(i.jeu);
      setCarte(i.carte);
      setCle(i.cleDefinie);
      setCharge(true);
    });
  }, [projet.chemin, placeChoisie?.nom]);

  useEffect(() => api.surEtapeJeuRoblox((p, t) => p === projet.chemin && setEtape(t)), [projet.chemin]);

  async function relier() {
    setErreur(null);
    setEtape(t('Recherche du jeu…'));
    try {
      setJeu(await api.relierJeuRoblox(projet.chemin, lien));
      setLien('');
    } catch (e) {
      setErreur((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
    setEtape(null);
  }

  async function recuperer() {
    setErreur(null);
    setEtape(t('Préparation…'));
    try {
      setCarte(await api.recupererCarteRoblox(projet.chemin, placeChoisie?.nom));
    } catch (e) {
      setErreur((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
    setEtape(null);
  }

  const occupe = etape !== null;
  const services = carte ? Object.entries(carte.services).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="panneau jeu-roblox">
      <div className="panneau-titre">
        <span>{t('Jeu Roblox')}</span>
      </div>
      {charge && (
        <div className="jeu-roblox-corps">
          {!cle && <p className="jeu-roblox-note erreur">{t('Il faut une clé Roblox : Réglages → Services → « Roblox Open Cloud ».')}</p>}

          {!jeu ? (
            <section className="jeu-roblox-carte">
              <h3>{t('Relier ce projet à son jeu')}</h3>
              <p className="jeu-roblox-note">{t('Colle le lien de la page du jeu sur roblox.com, ou le numéro de la place.')}</p>
              <input
                type="text"
                placeholder="https://www.roblox.com/games/123456789/…"
                value={lien}
                onChange={(e) => setLien(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && lien.trim() && !occupe && void relier()}
              />
              <button className="bouton principal" disabled={!lien.trim() || occupe} onClick={() => void relier()}>
                {t('Relier')}
              </button>
            </section>
          ) : (
            <>
              <section className="jeu-roblox-carte">
                <div className="jeu-roblox-entete">
                  <div>
                    <h3>{jeu.nom ?? t('Jeu Roblox')}</h3>
                    <span className="jeu-roblox-id">{t('Place {id}', { id: jeu.placeId })}</span>
                  </div>
                  <button className="bouton-lien" disabled={occupe} onClick={() => void api.relierJeuRoblox(projet.chemin, null).then(() => setJeu(null))}>
                    {t('Changer')}
                  </button>
                </div>
              </section>

              <section className="jeu-roblox-carte">
                <h3>{placeChoisie ? t('Map de {nom}', { nom: placeChoisie.nom }) : t('Map')}</h3>
                {places && places.length > 1 && (
                  <div className="puces-places">
                    {places.map((p) => (
                      <button key={p.nom} className={p.nom === placeChoisie?.nom ? 'actif' : ''} disabled={occupe} onClick={() => setPlaceMap(p.nom)}>
                        {p.nom}
                      </button>
                    ))}
                  </div>
                )}
                {carte ? (
                  <>
                    <p className="jeu-roblox-note">
                      {t('Récupérée le {date}', { date: date(carte.date) })} ·{' '}
                      <strong>{carte.total.toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR')}</strong> {t('objets')}
                    </p>
                    <ul className="jeu-roblox-services">
                      {services.map(([nom, n]) => (
                        <li key={nom}>
                          <span>{nom}</span>
                          <span>{n.toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR')}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="jeu-roblox-note">{t('Pas encore récupérée.')}</p>
                )}
                <p className="jeu-roblox-note">
                  {t(
                    'Ce que tu construis dans Studio (sans le code du projet). Enregistre d’abord dans Studio (Ctrl+S), puis récupère la map : elle sera gardée quand Lupo enverra le jeu sur Roblox.',
                  )}
                </p>
                {placeChoisie?.placeId === '0' && (
                  <p className="jeu-roblox-note erreur">{t('Relie d’abord la place {nom} à sa place Roblox (Places, plus bas).', { nom: placeChoisie.nom })}</p>
                )}
                <button className="bouton principal" disabled={occupe || !cle || placeChoisie?.placeId === '0'} onClick={() => void recuperer()}>
                  <ISync width={14} height={14} /> {carte ? t('Mettre à jour la map') : t('Récupérer la map')}
                </button>
              </section>

              <JeuxRelies projet={projet} onAller={onAller} />
            </>
          )}

          {etape && <p className="jeu-roblox-note etape">{etape}</p>}
          {erreur && <p className="jeu-roblox-note erreur">{erreur}</p>}

          <PlacesProjet projet={projet} jeuRelie={!!jeu} onChange={(i) => setPlaces(i.places)} />
        </div>
      )}
    </div>
  );
}
