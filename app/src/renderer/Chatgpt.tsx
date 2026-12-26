// ChatGPT dans Lupo : connexion au compte, modèles de l'abonnement et ligne « Avec ton abonnement ChatGPT » du chat.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Detections, EtatChatgpt, ModeleChatgpt, QuotaChatgpt } from '../shared/api';
import { api, messageErreur } from './api';
import { langueActuelle, t } from './i18n';

export const LIEN_USAGE = 'https://chatgpt.com/settings/usage';
const CLE_BIENVENUE = 'lupo.chatgpt.bienvenue';

// ---------- État partagé par tous les chats et les Réglages ----------

let etat: EtatChatgpt | null = null;
let demande = false; // état déjà demandé par un chat Claude
let modeles: ModeleChatgpt[] = [];
let modelesDe = ''; // compte dont la liste est chargée
const abonnes = new Set<() => void>();
const publier = () => abonnes.forEach((f) => f());

function recevoir(e: EtatChatgpt) {
  etat = e;
  if (!e.connecte) modelesDe = '';
  else if (modelesDe !== (e.email ?? '?')) {
    const pour = (modelesDe = e.email ?? '?');
    modeles = [];
    // Liste indisponible : « Par défaut » suffit pour discuter, nouvel essai au prochain affichage.
    api.modelesChatgpt().then(
      (l) => modelesDe === pour && ((modeles = l), publier()),
      (err) => {
        console.warn('[chatgpt] modèles :', messageErreur(err));
        if (modelesDe === pour) modelesDe = '';
      },
    );
  }
  publier();
}
const relire = () => void api.etatChatgpt().then(recevoir, () => {});
api.surCompteChatgpt(recevoir);

const abonner = (f: () => void) => {
  abonnes.add(f);
  return () => abonnes.delete(f);
};

/** Compte ChatGPT (null = pas encore lu). `utile` faux : rien n'est demandé. */
export function useCompteChatgpt(utile = true): EtatChatgpt | null {
  const e = useSyncExternalStore(abonner, () => etat);
  useEffect(() => {
    if (utile) relire();
  }, [utile]);
  return e;
}

/** Vrai si ChatGPT peut répondre (Codex installé, compte connecté). Lu une fois pour tous les chats. */
export function useChatgptPret(): boolean {
  const e = useSyncExternalStore(abonner, () => etat);
  useEffect(() => {
    if (!etat && !demande) {
      demande = true;
      relire();
    }
  }, []);
  return !!e?.codex && e.connecte;
}

export const useModelesChatgpt = () => useSyncExternalStore(abonner, () => modeles);

// ---------- Connexion ----------

/** Codex à installer, compte à connecter, ou compte connecté (Réglages → Agents, et chat tant que rien n'est prêt). */
export function CarteChatgpt() {
  const compte = useCompteChatgpt();
  const [attente, setAttente] = useState<'' | 'connexion' | 'installation'>('');
  const [message, setMessage] = useState('');
  const [det, setDet] = useState<Detections | null>(null);
  const sansCodex = !!compte && !compte.codex;

  useEffect(() => {
    if (!sansCodex) return;
    const verifier = () => {
      relire();
      void api.detecter().then(setDet, () => {});
    };
    verifier();
    window.addEventListener('focus', verifier); // retour de la fenêtre d'installation
    return () => window.removeEventListener('focus', verifier);
  }, [sansCodex]);

  async function connecter() {
    setMessage('');
    setAttente('connexion');
    try {
      recevoir(await api.connecterChatgpt());
    } catch (e) {
      setMessage(messageErreur(e));
    }
    setAttente('');
  }

  async function installer() {
    setMessage('');
    try {
      if (det && !det.node) await api.preparerClaude('node');
      else await api.preparerCodex('installer');
      setAttente('installation');
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  async function deconnecter() {
    setMessage('');
    try {
      if (!(await api.deconnecterChatgpt())) setMessage(t('Effacé de ce PC, mais OpenAI n’a pas confirmé : retire aussi Lupo dans les réglages de ChatGPT.'));
    } catch (e) {
      setMessage(messageErreur(e));
    }
  }

  if (!compte) return null;
  return (
    <div className="carte-chatgpt ia-chatgpt">
      <div className="etapes-claude">
        {!compte.codex ? (
          <>
            <button className="bouton principal" onClick={() => void installer()}>
              {det && !det.node ? t('Installer Node.js') : t('Installer Codex')}
            </button>
            <span className="aide">
              {attente === 'installation'
                ? t('Une fenêtre s’est ouverte : attends la fin, puis reviens ici.')
                : t('Outil officiel d’OpenAI, nécessaire pour parler à ChatGPT.')}
            </span>
          </>
        ) : compte.connecte ? (
          <>
            <button className="bouton" onClick={() => void deconnecter()}>
              {t('Se déconnecter')}
            </button>
            <span className="aide">{compte.email ? t('Connecté : {email}', { email: compte.email }) : t('Connecté')}</span>
          </>
        ) : attente === 'connexion' ? (
          <>
            <button className="bouton" onClick={() => void api.annulerConnexionChatgpt()}>
              {t('Annuler')}
            </button>
            <span className="aide">{t('Termine la connexion dans ton navigateur…')}</span>
          </>
        ) : (
          <>
            <button className="bouton-chatgpt" onClick={() => void connecter()}>
              {t('Continuer avec ChatGPT')}
            </button>
            <span className="aide" title={t('Aucun supplément à payer à Lupo. Lupo ne voit pas tes conversations de chatgpt.com.')}>
              {t('Utilise ton abonnement ChatGPT dans Lupo.')}
            </span>
          </>
        )}
      </div>
      {message && <p className="erreur-texte">{message}</p>}
    </div>
  );
}

// ---------- Ligne sous le chat ----------

function texteQuota(q: QuotaChatgpt): string {
  const duree = q.minutes >= 1440 ? t('{n} j', { n: Math.round(q.minutes / 1440) }) : t('{n} h', { n: Math.round(q.minutes / 60) });
  return `${duree} : ${Math.round(q.pourcent)} %`;
}

/** « Avec ton abonnement ChatGPT · 5 h : 12 % · Gérer » (demandé par OpenAI près de la saisie), et l'accueil la 1re fois. */
export function LigneAbonnement({ quota }: { quota?: QuotaChatgpt[] }) {
  const [accueil, setAccueil] = useState(() => !localStorage.getItem(CLE_BIENVENUE));
  const connus = (quota ?? []).filter((q) => q.minutes > 0);
  const retours = connus
    .filter((q) => q.retour > 0)
    .map((q) => `${texteQuota(q)} (${t('remis à zéro : {date}', { date: new Date(q.retour).toLocaleString(langueActuelle() === 'en' ? 'en-US' : 'fr-FR') })})`);
  return (
    <div className={`ligne-abonnement ${accueil ? 'premier-message' : ''}`}>
      <span title={retours.join('\n') || undefined}>
        {accueil ? t('Tes messages ici utilisent ton abonnement ChatGPT.') : t('Avec ton abonnement ChatGPT')}
        {connus.map((q) => ` · ${texteQuota(q)}`).join('')}
      </span>
      <a href={LIEN_USAGE} target="_blank" rel="noreferrer">
        {t('Gérer')}
      </a>
      {accueil && (
        <button
          className="lien-texte"
          onClick={() => {
            localStorage.setItem(CLE_BIENVENUE, '1');
            setAccueil(false);
          }}
        >
          {t('Compris')}
        </button>
      )}
    </div>
  );
}
