import Choix from './Choix';
import { useEffect, useState, type ReactNode } from 'react';
import { DESCRIPTIONS_STYLES_3D, NOMS_STYLES_3D, STYLES_3D, type AssetProjet, type DemandeCreation, type OutilCreation, type OutilsCreation, type Style3D } from '../shared/api';
import { api, messageErreur } from './api';
import { t } from './i18n';
import { ICube, IEtincelle, IImage, IMusique, ISon, IX } from './icones';

type Service = keyof OutilsCreation;

interface Outil {
  id: OutilCreation;
  nom: string;
  aide: string;
  icone: ReactNode;
  services: Service[];
  exemple: string;
}

const OUTILS: Outil[] = [
  {
    id: 'miniature',
    nom: 'Miniature',
    aide: 'Vignette du jeu (paysage)',
    icone: <IImage width={16} height={16} />,
    services: ['openai', 'gemini'],
    exemple: 'Un loup qui court dans une forêt magique la nuit, des pièces d’or qui volent',
  },
  {
    id: 'icone',
    nom: 'Icône',
    aide: 'Fond transparent, lisible en petit',
    icone: <IEtincelle width={15} height={15} />,
    services: ['openai', 'gemini'],
    exemple: 'Une épée en feu',
  },
  {
    id: 'image',
    nom: 'Image',
    aide: 'Interface, texture, décor…',
    icone: <IImage width={16} height={16} />,
    services: ['openai', 'gemini'],
    exemple: 'Un panneau de bois pour une boutique, style cartoon',
  },
  {
    id: 'modele',
    nom: '3D',
    aide: 'Modèle depuis un texte ou une image',
    icone: <ICube width={16} height={16} />,
    services: ['meshy', 'blender'],
    exemple: 'stylized low poly treasure chest, wooden with gold trim, game asset',
  },
  {
    id: 'bruitage',
    nom: 'Bruitage',
    aide: 'Effet sonore court',
    icone: <ISon width={16} height={16} />,
    services: ['elevenlabs'],
    exemple: 'coin pickup, bright cartoon chime',
  },
  {
    id: 'musique',
    nom: 'Musique',
    aide: 'Musique de fond',
    icone: <IMusique width={16} height={16} />,
    services: ['elevenlabs'],
    exemple: 'upbeat adventure music for a kids game, light orchestral',
  },
];

const NOMS_SERVICES: Record<Service, string> = {
  meshy: 'Meshy',
  elevenlabs: 'ElevenLabs',
  openai: 'OpenAI Images',
  gemini: 'Google Gemini',
  blender: 'Blender',
};

/** Infobulle de chaque IA dans le choix « IA utilisée ». */
const AIDES_SERVICES: Record<Service, string> = {
  meshy: 'IA 3D en ligne : formes libres, textures réalistes (crédits Meshy, 1 à 5 min)',
  blender: 'Claude écrit un script, Blender modélise sur ton PC : formes simples, couleurs unies, retouchable (.blend)',
  openai: 'Le meilleur pour les fonds transparents',
  gemini: 'Rapide, bon pour les scènes et décors',
  elevenlabs: 'Sons et musiques',
};

/** IA prise quand l'utilisateur n'a rien choisi (même règle que Lupo côté main). */
function serviceParDefaut(outil: OutilCreation, dispo: OutilsCreation | null, transparent: boolean): Service {
  if (outil === 'modele') return dispo?.meshy || !dispo?.blender ? 'meshy' : 'blender';
  if (outil === 'bruitage' || outil === 'musique') return 'elevenlabs';
  return (outil === 'icone' || transparent) && dispo?.openai ? 'openai' : dispo?.gemini ? 'gemini' : 'openai';
}

/** Images du projet utilisables comme départ d'un modèle 3D (révision courante, sinon la dernière avec un fichier). */
function imagesDuProjet(assets: AssetProjet[] | null): { nom: string; fichier: string }[] {
  return (assets ?? [])
    .filter((a) => a.type === 'image')
    .map((a) => {
      const r = a.revisions.find((x) => x.n === a.courante && x.fichier) ?? [...a.revisions].reverse().find((x) => x.fichier);
      return r?.fichier ? { nom: a.nom, fichier: r.fichier } : null;
    })
    .filter((x): x is { nom: string; fichier: string } => !!x);
}

/**
 * Fenêtre du bouton « Créer » : l'utilisateur fabrique lui-même un asset avec ses clés (Meshy, ElevenLabs, OpenAI, Gemini).
 * `depart` = « Nouvelle version » d'un asset (demande précédente pré-remplie).
 */
export function FenetreCreer({
  projet,
  assets,
  depart,
  onFermer,
  onCree,
}: {
  projet: string;
  assets: AssetProjet[] | null;
  depart?: DemandeCreation;
  onFermer: () => void;
  onCree: (id: string) => void;
}) {
  const [dispo, setDispo] = useState<OutilsCreation | null>(null);
  const [outil, setOutil] = useState<OutilCreation>(depart?.outil ?? 'icone');
  const [nom, setNom] = useState(depart?.nom ?? '');
  const [description, setDescription] = useState(depart?.description ?? '');
  const [format, setFormat] = useState<'carre' | 'paysage' | 'portrait'>(depart?.format ?? 'carre');
  const [transparent, setTransparent] = useState(depart?.transparent ?? false);
  const [service, setService] = useState<Service | ''>(depart?.service ?? '');
  const [source3D, setSource3D] = useState<'texte' | 'image'>(depart?.image ? 'image' : 'texte');
  const [image, setImage] = useState(depart?.image ?? '');
  const [textures, setTextures] = useState(depart?.textures ?? true);
  const [polygones, setPolygones] = useState(depart?.polygones ?? 8000);
  const [duree, setDuree] = useState<string>(depart?.duree ? String(depart.duree) : '');
  const [instrumental, setInstrumental] = useState(depart?.instrumental ?? true);
  // Style 3D (Blender) : celui de la demande précédente, sinon celui du projet, sinon Studs.
  const [style3d, setStyle3d] = useState<Style3D | null>(depart?.style ?? null);
  const [styleProjet, setStyleProjet] = useState<Style3D | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    void api
      .outilsCreation()
      .then(setDispo)
      .catch(() => setDispo({ meshy: false, elevenlabs: false, openai: false, gemini: false, blender: false }));
  }, []);
  useEffect(() => {
    void api
      .styleDuProjet(projet)
      .then(setStyleProjet)
      .catch(() => {});
  }, [projet]);
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !envoi && onFermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [envoi, onFermer]);

  const o = OUTILS.find((x) => x.id === outil)!;
  const actifs = (x: Outil) => x.services.filter((s) => dispo?.[s]);
  const possible = !!dispo && actifs(o).length > 0;
  const images = imagesDuProjet(assets);
  const estImage = outil === 'miniature' || outil === 'icone' || outil === 'image';
  // IA choisie : celle cochée si elle sert à cet outil et est disponible, sinon celle par défaut.
  const choisi: Service = service && o.services.includes(service) && (!dispo || dispo[service]) ? service : serviceParDefaut(outil, dispo, transparent);
  const parBlender = outil === 'modele' && choisi === 'blender';
  const depuisImage = outil === 'modele' && source3D === 'image' && !parBlender;
  const pret = possible && !envoi && (depuisImage ? !!image : description.trim().length > 0);
  const nouvelleVersion = !!depart?.asset;
  const styleChoisi: Style3D = style3d ?? styleProjet ?? 'studs';
  const raisonIndispo = (s: Service) =>
    s === 'blender'
      ? t('Blender introuvable : installe-le ou indique son chemin dans Réglages → Système')
      : t('Active {services} avec ta clé dans Réglages → Services', { services: NOMS_SERVICES[s] });

  async function creer() {
    setEnvoi(true);
    setErreur('');
    const d: DemandeCreation = {
      outil,
      nom: nom.trim() || description.trim().split(/\s+/).slice(0, 4).join(' ') || o.nom,
      description: description.trim(),
      ...(depart?.asset ? { asset: depart.asset } : {}),
      ...(estImage || outil === 'modele' ? { service: choisi as DemandeCreation['service'] } : {}),
      ...(outil === 'image' ? { format, transparent } : {}),
      ...(outil === 'modele' && !parBlender ? { textures, polygones, ...(depuisImage ? { image } : {}) } : {}),
      ...(parBlender ? { style: styleChoisi } : {}),
      ...(outil === 'bruitage' || outil === 'musique' ? { duree: duree ? Number(duree) : undefined } : {}),
      ...(outil === 'musique' ? { instrumental } : {}),
    };
    try {
      const r = await api.creerAsset(projet, d);
      onCree(r.id);
    } catch (e) {
      setErreur(messageErreur(e));
      setEnvoi(false);
    }
  }

  return (
    <div className="voile" onMouseDown={(e) => e.target === e.currentTarget && !envoi && onFermer()}>
      <div className="modale fenetre-creer" role="dialog" aria-labelledby="titre-creer">
        <div className="creer-tete">
          <h2 id="titre-creer">{nouvelleVersion ? t('Nouvelle version de « {nom} »', { nom: depart?.nom ?? '' }) : t('Créer un asset')}</h2>
          <button className="bouton-icone" onClick={onFermer} title={t('Fermer')}>
            <IX width={15} height={15} />
          </button>
        </div>
        <div className="creer-corps">
          <nav className="creer-outils">
            {OUTILS.map((x) => {
              const ok = !dispo || actifs(x).length > 0;
              return (
                <button
                  key={x.id}
                  className={`creer-outil ${outil === x.id ? 'actif' : ''} ${ok ? '' : 'indispo'}`}
                  disabled={nouvelleVersion && x.id !== outil}
                  onClick={() => setOutil(x.id)}
                >
                  <span className="creer-outil-icone">{x.icone}</span>
                  <span className="creer-outil-texte">
                    <strong>{t(x.nom)}</strong>
                    <small>{ok ? t(x.aide) : t('Active {services}', { services: x.services.map((s) => NOMS_SERVICES[s]).join(t(' ou ')) })}</small>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="creer-formulaire">
            {dispo && !possible ? (
              <p className="creer-indispo">
                {t('Pour cet outil, active')} <strong>{o.services.map((s) => NOMS_SERVICES[s]).join(t(' ou '))}</strong>{' '}
                {t('avec ta clé dans Réglages → Services.')}
              </p>
            ) : (
              <>
                <label className="champ">
                  <span>{t('Nom')}</span>
                  <input
                    type="text"
                    value={nom}
                    placeholder={o.id === 'modele' ? t('Coffre trésor') : o.id === 'musique' ? t('Musique du lobby') : t('Épée de feu')}
                    onChange={(e) => setNom(e.target.value)}
                    maxLength={60}
                  />
                </label>

                <div className="champ">
                  <span>{t('IA utilisée')}</span>
                  <div className="pilules-choix" role="radiogroup">
                    {o.services.map((s) => {
                      const ok = !dispo || dispo[s];
                      return (
                        <button
                          key={s}
                          role="radio"
                          aria-checked={choisi === s}
                          className={choisi === s ? 'actif' : ''}
                          disabled={!ok}
                          title={ok ? t(AIDES_SERVICES[s]) : raisonIndispo(s)}
                          onClick={() => setService(s)}
                        >
                          {choisi === s && (
                            <span className="pilule-coche" aria-hidden>
                              ✓
                            </span>
                          )}
                          {NOMS_SERVICES[s]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {parBlender && (
                  <div className="champ">
                    <span>{t('Style')}</span>
                    <div className="pilules-choix" role="radiogroup">
                      {STYLES_3D.map((s) => (
                        <button
                          key={s}
                          role="radio"
                          aria-checked={styleChoisi === s}
                          className={styleChoisi === s ? 'actif' : ''}
                          title={t(DESCRIPTIONS_STYLES_3D[s]) + (styleProjet === s ? ` · ${t('style du jeu')}` : '')}
                          onClick={() => setStyle3d(s)}
                        >
                          {styleChoisi === s && (
                            <span className="pilule-coche" aria-hidden>
                              ✓
                            </span>
                          )}
                          {t(NOMS_STYLES_3D[s])}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {outil === 'modele' && !parBlender && (
                  <div className="pilules-choix">
                    <button className={source3D === 'texte' ? 'actif' : ''} onClick={() => setSource3D('texte')}>
                      {t('Depuis un texte')}
                    </button>
                    <button
                      className={source3D === 'image' ? 'actif' : ''}
                      onClick={() => setSource3D('image')}
                      disabled={!images.length}
                      title={images.length ? '' : t('Aucune image dans les Assets du projet')}
                    >
                      {t('Depuis une image')}
                    </button>
                  </div>
                )}
                {depuisImage ? (
                  <label className="champ">
                    <span>{t('Image de départ (Assets du projet)')}</span>
                    <Choix value={image} onChange={(e) => setImage(e.target.value)}>
                      <option value="">{t('Choisis une image…')}</option>
                      {images.map((i) => (
                        <option key={i.fichier} value={i.fichier}>
                          {i.nom}
                        </option>
                      ))}
                    </Choix>
                  </label>
                ) : (
                  <label className="champ">
                    <span>
                      {outil === 'modele' || outil === 'bruitage' || outil === 'musique' ? t('Description (en anglais, c’est plus précis)') : t('Description')}
                    </span>
                    <textarea
                      autoFocus
                      rows={4}
                      value={description}
                      placeholder={t('Ex. : {exemple}', { exemple: t(o.exemple) })}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                )}

                <div className="creer-options">
                  {outil === 'image' && (
                    <>
                      <label className="champ petit">
                        <span>{t('Format')}</span>
                        <Choix value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
                          <option value="carre">{t('Carré')}</option>
                          <option value="paysage">{t('Paysage')}</option>
                          <option value="portrait">{t('Portrait')}</option>
                        </Choix>
                      </label>
                      <label className="case">
                        <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> {t('Fond transparent')}
                      </label>
                    </>
                  )}
                  {outil === 'modele' && !parBlender && (
                    <>
                      <label className="champ petit">
                        <span>{t('Détail')}</span>
                        <Choix value={polygones} onChange={(e) => setPolygones(Number(e.target.value))}>
                          <option value={1000}>{t('Très simple (1 000 faces)')}</option>
                          <option value={4000}>{t('Simple (4 000)')}</option>
                          <option value={8000}>{t('Normal (8 000)')}</option>
                          <option value={15000}>{t('Détaillé (15 000)')}</option>
                        </Choix>
                      </label>
                      <label className="case">
                        <input type="checkbox" checked={textures} onChange={(e) => setTextures(e.target.checked)} /> {t('Avec textures (plus cher)')}
                      </label>
                    </>
                  )}
                  {(outil === 'bruitage' || outil === 'musique') && (
                    <label className="champ petit">
                      <span>{t('Durée (secondes)')}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={duree}
                        placeholder={outil === 'musique' ? '60' : t('auto')}
                        onChange={(e) => setDuree(e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.'))}
                      />
                    </label>
                  )}
                  {outil === 'musique' && (
                    <label className="case">
                      <input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} /> {t('Sans paroles')}
                    </label>
                  )}
                </div>

                <p className="aide">
                  {parBlender
                    ? t('Claude écrit le script (ta connexion Claude), Blender modélise sur ton PC (environ 1 minute).')
                    : `${t('Payant : utilise tes crédits')} ${NOMS_SERVICES[choisi]}${outil === 'modele' ? ` ${t('(1 à 5 minutes)')}` : ''}.`}{' '}
                  {t('Le résultat arrive dans les Assets, déjà validé : rien ne part sur Roblox avant que tu cliques « Publier ».')}
                </p>
              </>
            )}
            {erreur && <p className="erreur-texte">{erreur}</p>}
          </div>
        </div>
        <div className="modale-actions">
          <button className="bouton" onClick={onFermer} disabled={envoi}>
            {t('Annuler')}
          </button>
          <button className="bouton principal" disabled={!pret} onClick={() => void creer()}>
            <IEtincelle width={13} height={13} /> {envoi ? t('Lancement…') : nouvelleVersion ? t('Créer la nouvelle version') : t('Créer')}
          </button>
        </div>
      </div>
    </div>
  );
}
