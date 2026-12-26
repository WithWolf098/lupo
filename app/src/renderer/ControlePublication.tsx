import { useCallback, useEffect, useState } from 'react';
import type { EtatControle, IdControle, PointControle } from '../shared/api';
import { api, messageErreur } from './api';
import { BoutonConfier } from './BoutonConfier';
import { demanderAgent, type Destination } from './demandesAgent';
import { ICoche, IEtincelle, IExterne, ISync } from './icones';
import { t, tn } from './i18n';

/** Phrase courte (une ligne) + explication (infobulle) de chaque cas. */
function phrases(p: PointControle): { texte: string; detail: string } {
  const v = p.valeurs ?? {};
  const n = Number(v.n ?? 0);
  const sansCode = { texte: t('Pas de code dans le projet : Lupo ne peut pas regarder'), detail: t('Le code de ce jeu est seulement dans Studio.') };
  switch (`${p.id}.${p.cas}`) {
    case 'maturite.pasRelie':
      return { texte: t('Maturité : relie le jeu pour lire le questionnaire'), detail: t('Panneau Roblox → relier le jeu. Lupo lit alors le questionnaire de maturité chez Roblox.') };
    case 'maturite.injoignable':
      return { texte: t('Maturité : Roblox ne répond pas'), detail: t('Réessaie plus tard avec « Revérifier ».') };
    case 'maturite.nonRempli':
      return {
        texte: t('Questionnaire de maturité pas rempli'),
        detail: t('Sans lui, Roblox traite le jeu comme « Modéré » : il n’est pas proposé aux plus jeunes. Creator Hub → ton jeu → Audience → Maturity & Compliance.'),
      };
    case 'maturite.combatToutPublic':
      return {
        texte: t('Maturité {nom} : ton jeu a du combat', { nom: t(String(v.nom)) }),
        detail: t('Le questionnaire dit « pour tout le monde », mais le code inflige des dégâts. Réponds à la partie Violence pour éviter une sanction.'),
      };
    case 'maturite.ok':
      return { texte: t('Maturité : {nom}', { nom: t(String(v.nom)) }), detail: t('Questionnaire rempli. Refais-le si le contenu du jeu change.') };
    case 'chat.ancien':
      return { texte: t('Ancien chat dans le code'), detail: t('Roblox a remplacé l’ancien chat (Chat, ChatService) par TextChatService : l’ancien ne marche plus.') };
    case 'chat.ancienStudio':
      return { texte: t('Studio utilise l’ancien chat'), detail: t('Dans Studio : TextChatService → ChatVersion = TextChatService.') };
    case 'chat.texteNonFiltre':
      return {
        texte: t('Texte écrit par les joueurs pas filtré ?'),
        detail: t('Le jeu a un champ de texte, mais aucun filtre de Roblox (FilterStringAsync). Tout texte montré aux autres joueurs doit être filtré, sinon le jeu peut être sanctionné.'),
      };
    case 'chat.ok':
      return { texte: t('Chat et texte des joueurs : en règle'), detail: t('TextChatService, et le texte des joueurs passe par le filtre de Roblox (ou il n’y en a pas).') };
    case 'chat.okSansStudio':
      return { texte: t('Chat : rien d’ancien dans le code'), detail: t('Ouvre la place dans Studio pour vérifier aussi la version du chat.') };
    case 'hasard.aucun':
      return { texte: t('Pas de tirage au hasard payant'), detail: t('Aucun œuf, coffre ou roue tiré au hasard dans le code.') };
    case 'hasard.sansAchat':
      return { texte: t('Tirages au hasard sans Robux : rien à afficher'), detail: t('Si la monnaie des tirages s’achète avec des Robux, les règles s’appliquent quand même.') };
    case 'hasard.sansChances':
      return { texte: t('Tirages payants : chances pas affichées ?'), detail: t('Roblox oblige à montrer chaque objet possible et sa chance en % (total 100 %) avant l’achat.') };
    case 'hasard.sansPays':
      return {
        texte: t('Tirages payants : pays interdits pas gérés'),
        detail: t('Dans certains pays, les tirages payants sont interdits : le jeu doit lire PolicyService (ArePaidRandomItemsRestricted) et proposer autre chose.'),
      };
    case 'hasard.lesDeux':
      return {
        texte: t('Tirages payants : chances et pays interdits pas gérés'),
        detail: t('Roblox oblige à montrer chaque objet possible et sa chance en % avant l’achat, et à bloquer les tirages payants dans les pays qui les interdisent (PolicyService).'),
      };
    case 'hasard.ok':
      return { texte: t('Tirages payants : chances affichées, pays gérés'), detail: t('Vérifie que le total des chances fait bien 100 %.') };
    case 'textures.sansStudio':
      return { texte: t('Textures : ouvre la place dans Studio pour les compter'), detail: t('Lupo compte les images de la place quand Studio est relié.') };
    case 'textures.beaucoup':
      return {
        texte: t('{n} images différentes : lourd sur téléphone', { n }),
        detail: t('Au-delà de 150, la place charge lentement et prend trop de mémoire. Réutilise les mêmes images, ou réduis-les à 512 px.'),
      };
    case 'textures.surfaces':
      return {
        texte: t('{n} matières détaillées : lourd sur téléphone', { n: Number(v.s ?? 0) }),
        detail: t('Chaque SurfaceAppearance charge 4 images. Garde-les pour ce qui se voit de près.'),
      };
    case 'textures.ok':
      return { texte: tn(n, 'Textures : {n} image, ça passe', 'Textures : {n} images, ça passe'), detail: t('Moins de 150 images différentes dans la place.') };
    case 'manette.rien':
      return { texte: t('Manette : rien de spécial à gérer'), detail: t('Le jeu n’utilise pas d’autre touche du clavier que celles de Roblox.') };
    case 'manette.ok':
      return { texte: t('Manette prise en charge'), detail: t('Le code gère des boutons de manette. Essaie quand même les menus à la manette.') };
    case 'manette.clavierSeul':
      return {
        texte: t('Touches {touches} sans bouton de manette', { touches: String(v.touches) }),
        detail: t('Sur console, ces actions sont impossibles. Ajoute un bouton de manette pour chacune (ContextActionService).'),
      };
    case 'remotes.aucun':
      return { texte: t('Pas de remote à protéger'), detail: t('Le jeu n’écoute aucun message des joueurs.') };
    case 'remotes.ok':
      return { texte: tn(n, '{n} remote contrôlé par le serveur', '{n} remotes contrôlés par le serveur'), detail: t('Chaque valeur envoyée par les joueurs est vérifiée avant d’être utilisée.') };
    case 'remotes.nonVerifies':
      return {
        texte: tn(n, '{n} remote à contrôler côté serveur', '{n} remotes à contrôler côté serveur'),
        detail: t('Le serveur utilise une valeur envoyée par le joueur sans la vérifier : un tricheur peut envoyer n’importe quoi (argent, dégâts…).'),
      };
    case 'cles.ok':
      return { texte: t('Pas de clé secrète dans le code'), detail: t('Clés API, cookies Roblox et webhooks Discord : rien trouvé.') };
    case 'cles.visibles':
      return {
        texte: tn(n, '{n} clé secrète visible par les joueurs', '{n} clés secrètes visibles par les joueurs'),
        detail: t('Le code client ou partagé arrive chez les joueurs : un tricheur peut lire la clé et s’en servir. Retire-la, puis crée une nouvelle clé et supprime l’ancienne.'),
      };
    case 'cles.serveur':
      return {
        texte: tn(n, '{n} clé secrète dans le code du serveur', '{n} clés secrètes dans le code du serveur'),
        detail: t('Les joueurs ne la voient pas, mais toute personne qui a une copie du projet peut la lire. Range-la dans les Secrets de l’expérience (Creator Hub).'),
      };
    case 'pieges.ok':
      return { texte: t('Pas de piège connu dans le code'), detail: t('Un seul ProcessReceipt, pas de données privées envoyées à tous, pas de WaitForChild sans délai côté serveur.') };
    case 'pieges.trouves':
      return {
        texte: t('Pièges dans le code : {quoi}', { quoi: String(v.quoi) }),
        detail: [
          Number(v.recus) ? t('ProcessReceipt est défini plusieurs fois : seul le dernier compte, les autres achats ne sont jamais donnés.') : '',
          Number(v.diffusion) ? t('FireAllClients envoie à tous les joueurs ce qui ressemble aux données d’un seul joueur (profil, inventaire…).') : '',
          Number(v.attente) ? t('WaitForChild sans délai côté serveur : si l’objet n’arrive jamais, le script reste bloqué pour toujours.') : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
  }
  return p.cas === 'sansCode' ? sansCode : { texte: p.cas, detail: '' };
}

/** Ce que l'agent doit faire, par sujet (rien pour la maturité : c'est un questionnaire à remplir soi-même). */
const CONSEILS: Partial<Record<IdControle, string>> = {
  chat: 'Utilise TextChatService, et filtre tout texte écrit par un joueur (TextService.FilterStringAsync côté serveur, skill serveur-securise).',
  hasard:
    'Avant chaque achat, affiche chaque objet possible et sa chance en % (total 100 %). Côté serveur, lis PolicyService:GetPolicyInfoForPlayerAsync().ArePaidRandomItemsRestricted : si c’est vrai, bloque le tirage payant et propose autre chose (skill monetisation).',
  textures: 'Réduis le nombre d’images différentes de la place (réutilise les mêmes, fusionne-les), en commençant par les moins visibles.',
  manette: 'Ajoute un bouton de manette pour chaque action au clavier (ContextActionService), et vérifie que les menus se parcourent à la manette.',
  remotes:
    'Vérifie côté serveur chaque valeur envoyée par le joueur (type, NaN, limites, valeur permise, distance, débit) comme dans le skill serveur-securise. Le client envoie une intention, jamais un résultat.',
  cles: 'Retire la clé du code. Lis-la avec HttpService:GetSecret("nom_du_secret"), dans un script serveur seulement ; si le client s’en servait, déplace l’appel côté serveur. N’écris jamais la clé ailleurs ni dans ta réponse. Dis-moi quel nom donner au secret dans le Creator Hub, et rappelle-moi de remplacer la clé par une nouvelle.',
  pieges:
    'Un seul MarketplaceService.ProcessReceipt pour tout le jeu (regroupe les produits dans une table). Les données d’un joueur partent avec FireClient(joueur, …), jamais FireAllClients. Côté serveur, donne un délai à WaitForChild (ex. 10) et gère le cas où l’objet n’arrive pas. Si un point est voulu, laisse-le et dis-le moi.',
};

const DEMANDE =
  'Contrôle avant publication de mon jeu Roblox. À corriger :\n\n{points}\n\nCorrige ça dans le code sans casser le reste. Vérifie avec un playtest dans Studio si tu peux. À la fin, dis-moi en une phrase par point ce que tu as changé.';

const aCorriger = (p: PointControle) => (p.etat === 'probleme' || p.etat === 'attention') && !!CONSEILS[p.id];

function decrire(p: PointControle): string {
  const { texte, detail } = phrases(p);
  const ou = p.endroits?.length ? `\n${t('Endroits :')} ${p.endroits.join(' ; ')}` : '';
  return `- ${texte} (${detail})${ou}\n  → ${t(CONSEILS[p.id] ?? '')}`;
}

function confier(projet: string, points: PointControle[], dest: Destination) {
  demanderAgent(projet, t(DEMANDE, { points: points.map(decrire).join('\n\n') }), dest);
}

const CLASSE: Record<PointControle['etat'], string> = { ok: 'ok', attention: 'attente', probleme: 'non', inconnu: 'inconnu' };

/** Partie « Le jeu » de la vérification avant publication (fenêtre Publier). */
export function ControlePublication({ projet, onConfie }: { projet: string; onConfie: () => void }) {
  const [etat, setEtat] = useState<EtatControle | null>(null);
  const [enCours, setEnCours] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  const lancer = useCallback(() => {
    setEnCours(true);
    setErreur(null);
    void api
      .controlePublication(projet)
      .then(setEtat)
      .catch((e) => setErreur(messageErreur(e)))
      .finally(() => setEnCours(false));
  }, [projet]);

  useEffect(lancer, [lancer]);

  const aFaire = etat?.points.filter(aCorriger) ?? [];
  return (
    <>
      <div className="controle-tete">
        <span>{t('Le jeu')}</span>
        <button className="bouton-icone" onClick={lancer} disabled={enCours} title={t('Revérifier')}>
          <ISync width={13} height={13} className={enCours ? 'tourne' : undefined} />
        </button>
      </div>
      <ul className="publication-verifs controle">
        {!etat && !erreur && <li className="attente">{t('Contrôle du jeu…')}</li>}
        {erreur && <li className="non">{erreur}</li>}
        {etat?.points.map((p) => {
          const { texte, detail } = phrases(p);
          const bulle = [detail, ...(p.endroits ?? [])].filter(Boolean).join('\n');
          return (
            <li key={p.id} className={CLASSE[p.etat]}>
              <span className="publication-point">
                {p.etat === 'ok' ? <ICoche width={11} height={11} strokeWidth={3} /> : p.etat === 'inconnu' ? '–' : '!'}
              </span>
              <span className="controle-texte" title={bulle}>
                {texte}
              </span>
              {p.lien && p.etat !== 'ok' && (
                <a className="bouton controle-action" href={p.lien} target="_blank" rel="noreferrer" title={t('Ouvrir le jeu dans le Creator Hub')}>
                  <IExterne width={12} height={12} /> {t('Ouvrir')}
                </a>
              )}
              {aCorriger(p) && (
                <BoutonConfier
                  chatgpt
                  projet={projet}
                  className="bouton controle-action"
                  defaut="nouvelle"
                  onConfier={(dest) => {
                    confier(projet, [p], dest);
                    onConfie();
                  }}
                  title={t('Un nouvel agent corrige ce point')}
                >
                  <IEtincelle width={12} height={12} /> {t('Corriger')}
                </BoutonConfier>
              )}
            </li>
          );
        })}
      </ul>
      {aFaire.length > 1 && (
        <BoutonConfier
          chatgpt
          projet={projet}
          className="bouton controle-tout"
          defaut="nouvelle"
          onConfier={(dest) => {
            confier(projet, aFaire, dest);
            onConfie();
          }}
          title={t('Un seul nouvel agent corrige tous les points')}
        >
          <IEtincelle width={13} height={13} /> {tn(aFaire.length, 'Tout corriger ({n} point)', 'Tout corriger ({n} points)')}
        </BoutonConfier>
      )}
    </>
  );
}
