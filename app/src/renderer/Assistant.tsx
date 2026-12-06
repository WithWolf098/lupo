import { useEffect, useState } from 'react';
import { SERVICES, type CategorieService, type Detections, type InfoService, type Reglages, type ResultatTest } from '../shared/api';
import { api, messageErreur } from './api';
import { ICoche, ICube, IDossier, IEtincelle } from './icones';
import { t } from './i18n';
import { changerPrefs, usePrefs } from './prefs';

// ---------- Morceaux réutilisés (assistant + Réglages) ----------

const LIENS_TELECHARGEMENT: Record<string, string> = {
  blender: 'https://www.blender.org/download/',
  studio: 'https://create.roblox.com/',
};

/** Saisie d'une clé : tester avant d'enregistrer, avec une sortie en cas d'échec. */
function SaisieCle({
  definie,
  lien,
  tester,
  enregistrer,
  supprimer,
}: {
  definie: boolean;
  lien?: string;
  tester: (cle?: string) => Promise<ResultatTest>;
  enregistrer: (cle: string) => Promise<void>;
  supprimer: () => Promise<void>;
}) {
  const [cle, setCle] = useState('');
  const [etat, setEtat] = useState<'' | 'test' | 'ok' | 'echec'>('');
  const [message, setMessage] = useState('');

  async function verifier(k?: string) {
    setEtat('test');
    setMessage(t('Test de la clé…'));
    const r = await tester(k);
    if (r.ok && k) {
      await enregistrer(k);
      setCle('');
    }
    setEtat(r.ok ? 'ok' : 'echec');
    setMessage(r.message);
  }

  return (
    <div className="saisie-cle" onClick={(e) => e.stopPropagation()}>
      <div className="ligne">
        <input
          type="password"
          placeholder={definie ? t('•••••••• (clé enregistrée)') : t('Colle ta clé ici')}
          value={cle}
          onChange={(e) => {
            setCle(e.target.value);
            setEtat('');
            setMessage('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && cle.trim() && verifier(cle.trim())}
        />
        {cle.trim() ? (
          <button className="bouton principal" disabled={etat === 'test'} onClick={() => verifier(cle.trim())}>
            {t('Tester et enregistrer')}
          </button>
        ) : definie ? (
          <>
            <button className="bouton" disabled={etat === 'test'} onClick={() => verifier()}>
              {t('Tester')}
            </button>
            <button
              className="bouton danger"
              onClick={() => {
                void supprimer();
                setEtat('');
                setMessage('');
              }}
            >
              {t('Supprimer')}
            </button>
          </>
        ) : null}
      </div>
      {message && (
        <p className={`etat-test ${etat}`}>
          {etat === 'test' && <span className="mini-spin" />}
          {etat === 'ok' && <ICoche width={13} height={13} />}
          {message}
        </p>
      )}
      {etat === 'echec' && cle.trim() && (
        <p className="aide">
          <button className="lien-texte" onClick={() => verifier(cle.trim())}>
            {t('Réessayer')}
          </button>{' '}
          ·{' '}
          <button
            className="lien-texte"
            onClick={async () => {
              await enregistrer(cle.trim());
              setCle('');
              setEtat('');
              setMessage(t('Clé enregistrée sans test.'));
            }}
          >
            {t('Enregistrer quand même')}
          </button>
        </p>
      )}
      {lien && !definie && (
        <p className="aide">
          {t('Pas encore de clé ?')}{' '}
          <a href={lien} target="_blank" rel="noreferrer">
            {t('La créer sur le site')}
          </a>{' '}
          {t('(s’ouvre dans le navigateur).')}
        </p>
      )}
    </div>
  );
}

/**
 * ChatGPT (abonnement) : Lupo lance Codex, l'outil officiel d'OpenAI, qui garde lui-même la connexion au compte.
 * Étapes : Node.js → installer Codex → se connecter avec ChatGPT. Revérifie en revenant dans Lupo.
 */
function EtapesCodex({ det, onDetections }: { det: Detections | null; onDetections?: (d: Detections) => void }) {
  const [attente, setAttente] = useState<'' | 'node' | 'installer' | 'connecter'>('');
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    if (!onDetections) return;
    const verifier = () => void api.detecter().then(onDetections);
    window.addEventListener('focus', verifier);
    return () => window.removeEventListener('focus', verifier);
  }, [onDetections]);

  async function faire(action: 'node' | 'installer' | 'connecter' | 'deconnecter') {
    setErreur('');
    try {
      if (action === 'node') await api.preparerClaude('node');
      else if (action === 'deconnecter') {
        await api.deconnecterCodex();
        if (onDetections) onDetections(await api.detecter());
      } else await api.preparerCodex(action);
      setAttente(action === 'deconnecter' ? '' : action);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  if (!det) return null;
  const fenetre = t('Une fenêtre s’est ouverte : attends la fin, puis reviens ici.');
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="etapes-claude">
        {!det.codex && !det.node ? (
          <>
            <button className="bouton principal" onClick={() => void faire('node')}>
              {t('Installer Node.js')}
            </button>
            <span className="aide">{attente === 'node' ? fenetre : t('Nécessaire pour installer Codex.')}</span>
          </>
        ) : !det.codex ? (
          <>
            <button className="bouton principal" onClick={() => void faire('installer')}>
              {t('Installer Codex')}
            </button>
            <span className="aide">{attente === 'installer' ? fenetre : t('Paquet officiel d’OpenAI (npm).')}</span>
          </>
        ) : det.codexConnexion !== 'chatgpt' ? (
          <>
            <button className="bouton principal" onClick={() => void faire('connecter')}>
              {t('Se connecter')}
            </button>
            <span className="aide">
              {attente === 'connecter'
                ? t('Connecte-toi dans la fenêtre qui s’est ouverte, puis reviens ici.')
                : det.codexConnexion === 'cle'
                  ? t('Codex utilise une clé API (payante) : reconnecte-le avec « Sign in with ChatGPT ».')
                  : t('Choisis « Sign in with ChatGPT » avec ton compte Plus ou plus.')}
            </span>
          </>
        ) : (
          <>
            <button className="bouton" onClick={() => void faire('deconnecter')}>
              {t('Se déconnecter')}
            </button>
            <span className="aide">{t('Prêt : les images passent par ton abonnement.')}</span>
          </>
        )}
        {onDetections && (
          <button className="lien-texte" onClick={() => void api.detecter().then(onDetections)}>
            {t('Vérifier')}
          </button>
        )}
      </div>
      {erreur && <p className="erreur-texte">{erreur}</p>}
    </div>
  );
}

/** Carte d'un service (Blender, Meshy, ElevenLabs…) : cliquer = l'activer ou le désactiver. */
export function CarteService({
  s,
  reglages,
  det,
  onChange,
  onDetections,
}: {
  s: InfoService;
  reglages: Reglages;
  det: Detections | null;
  onChange: (r: Reglages) => void;
  onDetections?: (d: Detections) => void;
}) {
  const etat = reglages.services[s.id];
  const actif = !!etat?.actif && s.connexion !== 'bientot';
  const detecte = s.id === 'blender' ? !!det?.blender : s.id === 'studio' ? !!det?.studio : undefined;

  async function basculer() {
    if (s.connexion === 'bientot') return;
    onChange(await api.reglerService(s.id, { actif: !actif }));
  }

  let badge: React.ReactNode = null;
  if (s.connexion === 'bientot')
    badge = (
      <span className="pastille-etat">
        {t('Bientôt')}
        {detecte ? ` · ${t('détecté')}` : ''}
      </span>
    );
  else if (s.connexion === 'local' && det)
    badge = detecte ? (
      <span className="pastille-etat travail">
        <span className="point" />
        {t('Installé')}
      </span>
    ) : (
      <span className="pastille-etat attente">{t('Introuvable')}</span>
    );
  else if (s.connexion === 'codex' && actif && det)
    badge = !det.codex ? (
      <span className="pastille-etat attente">{t('Pas installé')}</span>
    ) : det.codexConnexion === 'chatgpt' ? (
      <span className="pastille-etat travail">
        <span className="point" />
        {t('Connecté')}
      </span>
    ) : (
      <span className="pastille-etat attente">{det.codexConnexion === 'cle' ? t('Connecté par clé API') : t('Pas connecté')}</span>
    );
  else if (s.connexion === 'cle' && actif)
    badge = etat?.cleDefinie ? (
      <span className="pastille-etat travail">
        <span className="point" />
        {t('Clé enregistrée')}
      </span>
    ) : (
      <span className="pastille-etat attente">{t('Clé manquante')}</span>
    );

  return (
    <div
      className={`carte-service ${actif ? 'active' : ''} ${s.connexion === 'bientot' ? 'bientot' : ''}`}
      role="button"
      tabIndex={0}
      onClick={basculer}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && basculer()}
    >
      <div className="carte-service-tete">
        <span className={`case-service ${actif ? 'cochee' : ''}`}>{actif && <ICoche width={12} height={12} />}</span>
        <strong>{s.nom}</strong>
        {s.recommande && <span className="badge-reco">{t('Recommandé')}</span>}
        <span className="pousse" />
        {badge}
      </div>
      <p className="aide">{t(s.description)}</p>
      {actif && s.connexion === 'cle' && (
        <SaisieCle
          definie={!!etat?.cleDefinie}
          lien={s.lienCle}
          tester={(cle) => api.testerService(s.id, cle)}
          enregistrer={async (cle) => onChange(await api.reglerService(s.id, { cle }))}
          supprimer={async () => onChange(await api.reglerService(s.id, { cle: '' }))}
        />
      )}
      {actif && s.connexion === 'codex' && <EtapesCodex det={det} onDetections={onDetections} />}
      {actif && s.connexion === 'local' && det && (
        <p className="aide" onClick={(e) => e.stopPropagation()}>
          {s.id === 'blender' && det.blender && (
            <>
              {t('Utilisé ici :')} <code>{det.blender}</code>
            </>
          )}
          {s.id === 'studio' && det.studio && (
            <>
              {t(
                'Ouvre ta place dans Studio et active les outils MCP pour que les agents la voient. Les données envoyées à l’IA restent celles de ta place ; aucune donnée de joueur n’est lue.',
              )}
            </>
          )}
          {!detecte && (
            <>
              {t('Pas trouvé sur ce PC.')}{' '}
              <a href={LIENS_TELECHARGEMENT[s.id]} target="_blank" rel="noreferrer">
                {t('Le télécharger')}
              </a>
              {t(', puis reviens ici.')}
            </>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Connexion à Claude. Abonnement : Lupo lance le Claude Code officiel installé sur ce PC, et c'est lui qui se
 * connecte au compte Claude (Lupo ne voit jamais le jeton). Clé API : facturée à l'usage par Anthropic.
 */
export function CarteClaude({
  reglages,
  det,
  onChange,
  onDetections,
}: {
  reglages: Reglages;
  det?: Detections | null;
  onChange: (r: Reglages) => void;
  onDetections?: (d: Detections) => void;
}) {
  const [attente, setAttente] = useState<'' | 'installer' | 'connecter'>('');
  const [erreur, setErreur] = useState('');

  // Revenir dans Lupo après l'installation / la connexion (fenêtre PowerShell) → vérifier à nouveau.
  useEffect(() => {
    if (!onDetections) return;
    const verifier = () => void api.detecter().then(onDetections);
    window.addEventListener('focus', verifier);
    return () => window.removeEventListener('focus', verifier);
  }, [onDetections]);

  async function preparer(action: 'installer' | 'connecter') {
    setErreur('');
    try {
      await api.preparerClaude(action);
      setAttente(action);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  async function deconnecter() {
    setErreur('');
    try {
      await api.deconnecterClaude();
      setAttente('');
    } catch (e) {
      setErreur(messageErreur(e));
    }
    if (onDetections) onDetections(await api.detecter());
  }

  const choisir = async (auth: Reglages['auth']) => {
    if (auth !== reglages.auth) onChange(await api.ecrireReglages({ auth }));
  };
  const abo = reglages.auth === 'abonnement';
  let etatAbo: React.ReactNode = null;
  if (det) {
    if (!det.claudeOfficiel) etatAbo = <span className="pastille-etat attente">{t('Pas installé')}</span>;
    else if (!det.claudeConnecte) etatAbo = <span className="pastille-etat attente">{t('Pas connecté')}</span>;
    else
      etatAbo = (
        <span className="pastille-etat travail">
          <span className="point" />
          {t('Connecté')}
        </span>
      );
  }

  return (
    <div className="carte-service active claude">
      <div className="carte-service-tete">
        <span className="logo-service">
          <IEtincelle width={14} height={14} />
        </span>
        <strong>Claude</strong>
        <span className="badge-reco">{t('Recommandé')}</span>
      </div>
      <p className="aide">{t('Écrit le code de ton jeu, crée les assets et pilote les autres outils.')}</p>

      <label className="choix">
        <input type="radio" name="auth-claude" checked={abo} onChange={() => void choisir('abonnement')} />
        <span>
          <span className="choix-titre">
            <strong>{t('Ton abonnement Claude (Pro ou Max)')}</strong>
            {abo && etatAbo}
          </span>
          <span className="aide">
            {t(
              'Lupo utilise Claude Code, l’outil officiel d’Anthropic installé sur ce PC, avec ton quota. Ta connexion reste dans Claude Code : Lupo ne la voit jamais.',
            )}
          </span>
        </span>
      </label>
      {abo && det && (
        <div className="etapes-claude" onClick={(e) => e.stopPropagation()}>
          {!det.claudeOfficiel ? (
            <>
              <button className="bouton principal" onClick={() => void preparer('installer')}>
                {t('Installer Claude Code')}
              </button>
              <span className="aide">
                {attente === 'installer'
                  ? t('Une fenêtre s’est ouverte : attends la fin, puis reviens ici.')
                  : t('Téléchargé depuis le site officiel d’Anthropic.')}
              </span>
            </>
          ) : !det.claudeConnecte ? (
            <>
              <button className="bouton principal" onClick={() => void preparer('connecter')}>
                {t('Se connecter')}
              </button>
              <span className="aide">
                {attente === 'connecter'
                  ? t('Connecte-toi dans la fenêtre qui s’est ouverte, puis reviens ici.')
                  : t('Ouvre Claude Code pour te connecter à ton compte Claude.')}
              </span>
            </>
          ) : (
            <>
              <button className="bouton" onClick={() => void deconnecter()}>
                {t('Se déconnecter')}
              </button>
              <span className="aide">{t('Prêt. Se déconnecter permet de connecter un autre compte (termine les conversations en cours).')}</span>
            </>
          )}
          {onDetections && (
            <button className="lien-texte" onClick={() => void api.detecter().then(onDetections)}>
              {t('Vérifier')}
            </button>
          )}
        </div>
      )}
      {erreur && <p className="erreur-texte">{erreur}</p>}

      <label className="choix">
        <input type="radio" name="auth-claude" checked={!abo} onChange={() => void choisir('cle')} />
        <span>
          <strong>{t('Clé API Anthropic')}</strong>
          <span className="aide">
            {t('Créée sur console.anthropic.com, facturée à l’usage par Anthropic (séparément de l’abonnement). Chiffrée par Windows sur ce PC.')}
          </span>
        </span>
      </label>
      {!abo && (
        <SaisieCle
          definie={reglages.cleApiDefinie}
          lien="https://console.anthropic.com/settings/keys"
          tester={(cle) => api.testerService('anthropic', cle)}
          enregistrer={async (cleApi) => onChange(await api.ecrireReglages({ cleApi }))}
          supprimer={async () => onChange(await api.ecrireReglages({ cleApi: '' }))}
        />
      )}
      {!abo && <BudgetMois />}
    </div>
  );
}

/** Clé API : budget Claude par mois (maximum de la jauge de dépense de la barre du bas). */
function BudgetMois() {
  const prefs = usePrefs();
  const [texte, setTexte] = useState(prefs.budgetMois ? String(prefs.budgetMois) : '');
  const valider = () => {
    const n = Number(texte.replace(',', '.'));
    const v = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
    setTexte(v ? String(v) : '');
    if (v !== prefs.budgetMois) void changerPrefs({ budgetMois: v });
  };
  return (
    <div className="budget-claude">
      <label>
        <span>{t('Budget par mois')}</span>
        <input
          type="text"
          inputMode="decimal"
          placeholder={t('aucun')}
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={valider}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <span>$</span>
      </label>
      <span className="aide">
        {t('La dépense du jour et du mois s’affiche en bas de Lupo. Le budget sert de repère (orange à 75 %, rouge à 90 %) ; rien n’est bloqué.')}
      </span>
    </div>
  );
}

/** Node.js : obligatoire pour compiler les jeux TypeScript (roblox-ts). Installé par winget dans une fenêtre à part. */
export function CarteNode({ det, onDetections }: { det?: Detections | null; onDetections?: (d: Detections) => void }) {
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    if (!onDetections) return;
    const verifier = () => void api.detecter().then(onDetections);
    window.addEventListener('focus', verifier);
    return () => window.removeEventListener('focus', verifier);
  }, [onDetections]);

  async function installer() {
    setErreur('');
    try {
      await api.preparerClaude('node');
      setAttente(true);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  return (
    <div className="carte-service active">
      <div className="carte-service-tete">
        <strong>Node.js</strong>
        <span className="badge-reco">{t('Obligatoire')}</span>
        <span className="pousse" />
        {det &&
          (det.node ? (
            <span className="pastille-etat travail">
              <span className="point" />
              {t('Installé')}
            </span>
          ) : (
            <span className="pastille-etat attente">{t('Pas installé')}</span>
          ))}
      </div>
      <p className="aide">{t('Compile le code TypeScript de tes jeux en Luau pour Roblox. Gratuit, installé une seule fois.')}</p>
      {det && !det.node && (
        <div className="etapes-claude">
          <button className="bouton principal" onClick={() => void installer()}>
            {t('Installer Node.js')}
          </button>
          <span className="aide">
            {attente ? t('Une fenêtre s’est ouverte : attends la fin, puis reviens ici.') : t('Version LTS officielle, installée par Windows (winget).')}
          </span>
          {onDetections && (
            <button className="lien-texte" onClick={() => void api.detecter().then(onDetections)}>
              {t('Vérifier')}
            </button>
          )}
        </div>
      )}
      {det?.node && (
        <p className="aide">
          {t('Utilisé ici :')} <code>{det.node}</code>
        </p>
      )}
      {erreur && <p className="erreur-texte">{erreur}</p>}
    </div>
  );
}

export const claudePret = (r: Reglages, det?: Detections | null) => (r.auth === 'cle' ? r.cleApiDefinie : !!det?.claudeOfficiel && !!det.claudeConnecte);

// ---------- L'assistant ----------

interface Etape {
  titre: string;
  court: string;
  categorie?: CategorieService;
  facultative?: boolean;
}

const ETAPES: Etape[] = [
  { titre: 'Bienvenue', court: 'Bienvenue' },
  { titre: 'Où ranger tes fichiers ?', court: 'Stockage' },
  { titre: 'Connecte ton IA', court: 'IA', categorie: 'ia' },
  { titre: 'Modèles 3D', court: 'Modélisation', categorie: 'modele', facultative: true },
  { titre: 'Sons et musiques', court: 'Sons', categorie: 'son', facultative: true },
  { titre: 'Images', court: 'Images', categorie: 'image', facultative: true },
  { titre: 'Tout est prêt !', court: 'Prêt' },
];

const INTRO: Partial<Record<CategorieService, string>> = {
  ia: 'L’IA principale écrit le code de ton jeu et dirige les autres outils.',
  modele: 'Pour créer les modèles 3D de ton jeu. Choisis-en autant que tu veux, ou passe cette étape.',
  son: 'Pour générer les effets sonores, voix et musiques. Tu peux aussi importer tes propres sons dans la bibliothèque.',
  image: 'Pour les icônes, interfaces, textures et miniatures du jeu.',
};

export function Assistant({ onFini }: { onFini: () => void }) {
  const [n, setN] = useState(0);
  const [r, setR] = useState<Reglages | null>(null);
  const [det, setDet] = useState<Detections | null>(null);
  const [dossier, setDossier] = useState('');
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    void api.lireReglages().then((x) => {
      setR(x);
      setDossier(x.racine);
    });
    void api.detecter().then(setDet);
  }, []);

  if (!r) return null;
  const etape = ETAPES[n];
  const derniere = n === ETAPES.length - 1;

  async function suivant() {
    setErreur('');
    try {
      if (n === 1 && dossier.trim() && dossier.trim() !== r!.racine) setR(await api.changerRacine(dossier.trim()));
      if (derniere) {
        await api.ecrireReglages({ assistantFini: true });
        onFini();
        return;
      }
      setN(n + 1);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  const actifs = (c: CategorieService) => SERVICES.filter((s) => s.categorie === c && r.services[s.id]?.actif && s.connexion !== 'bientot');
  const servicesDe = (c: CategorieService) => SERVICES.filter((s) => s.categorie === c);

  return (
    <main className="assistant">
      <aside className="assistant-etapes">
        <div className="assistant-marque">
          <ICube width={18} height={18} /> {t('Premier lancement')}
        </div>
        <ol>
          {ETAPES.map((e, i) => (
            <li key={e.court} className={i === n ? 'actuelle' : i < n ? 'faite' : ''}>
              <button disabled={i > n} onClick={() => setN(i)}>
                <span className="num-etape">{i < n ? <ICoche width={12} height={12} /> : i + 1}</span>
                {t(e.court)}
                {e.facultative && <span className="attenue petit">{t('facultatif')}</span>}
              </button>
            </li>
          ))}
        </ol>
        <p className="aide">{t('Tout se modifie plus tard dans les Réglages (roue dentée).')}</p>
      </aside>

      <section className="assistant-contenu">
        <div className="assistant-page" key={n}>
          <h1>{t(etape.titre)}</h1>

          {n === 0 && (
            <>
              <p className="intro">
                {t(
                  'On va préparer le logiciel en quelques étapes : où ranger tes fichiers, quelle IA écrit ton code, et quels outils créent tes modèles 3D, sons et images.',
                )}
              </p>
              <ul className="liste-bienvenue">
                <li>
                  <IDossier />{' '}
                  <span>
                    <strong>{t('Un dossier')}</strong> {t('pour ta bibliothèque d’assets, partagée entre tous tes jeux.')}
                  </span>
                </li>
                <li>
                  <IEtincelle />{' '}
                  <span>
                    <strong>{t('Ton IA')}</strong> {t(': Claude, avec ton abonnement (Pro ou Max) ou une clé API.')}
                  </span>
                </li>
                <li>
                  <ICube />{' '}
                  <span>
                    <strong>{t('Tes outils de création')}</strong> {t(': Blender, Roblox Studio, Meshy, ElevenLabs… Tout est facultatif.')}
                  </span>
                </li>
              </ul>
              <p className="aide">{t('Environ 2 minutes. Les clés sont chiffrées par Windows et ne quittent jamais ce PC, sauf vers le service concerné.')}</p>
            </>
          )}

          {n === 1 && (
            <>
              <p className="intro">
                {t('Ce dossier contient ta')} <strong>{t('bibliothèque')}</strong>{' '}
                {t('(modèles, images, sons réutilisables dans tous tes jeux) et la liste de tes projets. Tes projets, eux, vont où tu veux.')}
              </p>
              <label className="champ">
                <span>{t('Dossier de stockage')}</span>
                <div className="ligne">
                  <input value={dossier} onChange={(e) => setDossier(e.target.value)} />
                  <button
                    className="bouton"
                    onClick={async () => {
                      const d = await api.choisirDossier(dossier);
                      if (d) setDossier(d);
                    }}
                  >
                    <IDossier width={15} height={15} /> {t('Parcourir…')}
                  </button>
                </div>
              </label>
              <p className="aide">
                {t(
                  'Si le dossier contient déjà une bibliothèque, elle est reprise telle quelle. Choisis un disque avec de la place : les modèles 3D et les sons prennent vite de l’espace.',
                )}
              </p>
            </>
          )}

          {etape.categorie && (
            <>
              <p className="intro">{t(INTRO[etape.categorie] ?? '')}</p>
              <div className="grille-services">
                {etape.categorie === 'ia' && <CarteClaude reglages={r} det={det} onChange={setR} onDetections={setDet} />}
                {etape.categorie === 'ia' && <CarteNode det={det} onDetections={setDet} />}
                {servicesDe(etape.categorie).map((s) => (
                  <CarteService key={s.id} s={s} reglages={r} det={det} onChange={setR} onDetections={setDet} />
                ))}
              </div>
            </>
          )}

          {derniere && (
            <>
              <p className="intro">{t('Voici ce qui est branché. Tu peux tout changer dans les Réglages.')}</p>
              <ul className="resume">
                <LigneResume nom="Stockage" ok texte={r.racine} />
                <LigneResume
                  nom="IA"
                  ok={claudePret(r, det)}
                  texte={
                    r.auth === 'cle'
                      ? claudePret(r, det)
                        ? t('Claude (clé API)')
                        : t('Clé API Claude manquante')
                      : claudePret(r, det)
                        ? t('Claude (ton abonnement)')
                        : !det?.claudeOfficiel
                          ? t('Claude Code pas installé')
                          : t('Claude Code pas connecté')
                  }
                />
                <LigneResume nom="Node.js" ok={!!det?.node} texte={det?.node ? t('Installé') : t('Pas installé : tes jeux ne pourront pas compiler')} />
                {(['modele', 'son', 'image'] as CategorieService[]).map((c) => {
                  const a = actifs(c);
                  const manque = a.filter((s) => s.connexion === 'cle' && !r.services[s.id]?.cleDefinie);
                  return (
                    <LigneResume
                      key={c}
                      nom={ETAPES.find((e) => e.categorie === c)!.court}
                      ok={a.length > 0 && !manque.length}
                      neutre={!a.length}
                      texte={
                        a.length
                          ? a.map((s) => s.nom).join(', ') + (manque.length ? ` (${t('clé manquante :')} ${manque.map((s) => s.nom).join(', ')})` : '')
                          : t('Aucun pour l’instant')
                      }
                    />
                  );
                })}
              </ul>
            </>
          )}

          {erreur && <p className="erreur-texte">{erreur}</p>}
        </div>

        <footer className="assistant-pied">
          <span className="attenue petit">{t('Étape {n} sur {total}', { n: n + 1, total: ETAPES.length })}</span>
          <div className="progression">
            <span style={{ width: `${((n + 1) / ETAPES.length) * 100}%` }} />
          </div>
          <span className="pousse" />
          {n > 0 && (
            <button className="bouton" onClick={() => setN(n - 1)}>
              {t('Retour')}
            </button>
          )}
          {n > 1 && !derniere && (
            <button className="bouton" onClick={() => setN(n + 1)}>
              {t('Passer pour l’instant')}
            </button>
          )}
          <button className="bouton principal grand" onClick={suivant}>
            {n === 0 ? t('Commencer') : derniere ? t('Ouvrir le logiciel') : t('Continuer')}
          </button>
        </footer>
      </section>
    </main>
  );
}

function LigneResume({ nom, texte, ok, neutre }: { nom: string; texte: string; ok: boolean; neutre?: boolean }) {
  return (
    <li className={neutre ? 'neutre' : ok ? 'ok' : 'manque'}>
      <span className="point-resume">
        {ok && <ICoche width={11} height={11} />}
        {!ok && !neutre && '!'}
      </span>
      <strong>{t(nom)}</strong>
      <span className="attenue">{texte}</span>
    </li>
  );
}
