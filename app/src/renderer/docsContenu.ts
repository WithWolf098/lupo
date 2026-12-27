/**
 * Contenu de la documentation de Lupo (bouton « Documentation » de la barre de titre).
 * Mini-Markdown : `## Titre`, `- liste`, `> astuce`, ligne vide = nouveau paragraphe, **gras**, `code`.
 * Pour ajouter une page : une entrée dans une section (ou une nouvelle section).
 */
export interface PageDoc {
  id: string;
  titre: string;
  resume: string;
  corps: string;
}
export interface SectionDoc {
  titre: string;
  pages: PageDoc[];
}

export const DOCS: SectionDoc[] = [
  {
    titre: 'Bienvenue',
    pages: [
      {
        id: 'bienvenue',
        titre: 'Bienvenue dans Lupo',
        resume: 'Ce que fait Lupo, et par où commencer.',
        corps: `Lupo est un **logiciel de bureau tout-en-un** pour créer des jeux Roblox avec l'aide de l'IA. Il regroupe dans une seule fenêtre ce qui demandait avant d'ouvrir VS Code, Blender, Obsidian et Roblox Studio en même temps : tes projets, ton code, un terminal, une bibliothèque d'assets, et **plusieurs agents Claude qui travaillent en parallèle**.

Tout reste **en local** sur ton PC : pas de serveur Lupo, tes projets et tes clés restent chez toi.

## Tu veux…
- Savoir ce que c'est → **Ce qu'est Lupo** et **Toutes les fonctionnalités**.
- Démarrer → **Premier lancement**, puis **Premier projet**.
- Faire travailler l'IA → la section **Les agents IA**.
- Voir le résultat dans Roblox Studio → la section **Roblox Studio**.
- Créer des images, des modèles 3D, des sons → la section **Les assets**.
- Revenir en arrière ou comprendre où vivent tes fichiers → la section **Ton projet**.
- Régler l'apparence, la langue, les clés → la section **Paramètres**.
- Réparer un souci → la section **Aide et dépannage**.

> Cette documentation est dans l'application : tu peux la rouvrir à tout moment avec le bouton **Documentation**, à gauche du journal d'erreurs, en haut à droite.`,
      },
    ],
  },
  {
    titre: 'Découvrir Lupo',
    pages: [
      {
        id: 'ce-quest-lupo',
        titre: 'Ce qu’est Lupo',
        resume: 'L’idée de base et pour qui c’est fait.',
        corps: `Créer un jeu Roblox demande beaucoup d'outils : un éditeur de code, Blender pour les modèles, un endroit pour les notes, Roblox Studio pour tester, des générateurs d'images et de sons… Lupo les **réunit dans un seul logiciel**.

Au centre, des **agents IA** (Claude) qui écrivent et corrigent le code de ton jeu, regardent ce qui se passe dans Studio, testent le jeu et fabriquent des assets. Toi, tu décides, tu valides et tu joues.

## Pour qui ?
Pour toute personne qui veut faire des jeux Roblox plus vite, sans jongler entre dix fenêtres, même sans être développeur.

## Les principes
- **Un seul logiciel** : projets, code, terminal, assets, agents.
- **Local** : tes fichiers restent sur ton PC, dans un dossier que tu choisis.
- **Roblox d'abord** : les jeux sont codés en **TypeScript** (roblox-ts, compilé en Luau).
- **Tu gardes la main** : rien n'est envoyé sur Roblox sans ton accord, chaque asset est validé par toi.
- **Gratuit** : Lupo est distribué gratuitement, avec des mises à jour automatiques.`,
      },
      {
        id: 'fonctionnalites',
        titre: 'Toutes les fonctionnalités',
        resume: 'La liste complète de ce que Lupo sait faire.',
        corps: `## Projets et code
- Plusieurs projets ouverts en onglets (glisse pour réordonner, rouverts au lancement).
- Éditeur de code (Monaco) avec **erreurs TypeScript soulignées** en direct.
- Terminal intégré, section **Carte** du jeu, panneau **Notes**.
- **Versions** automatiques du projet, avec avant / après et « Revenir ici ».

## Agents IA
- Plusieurs agents Claude en parallèle, **équipes d'agents** en un clic, historique des conversations.
- Pièces jointes (image, fichier), commandes « / », **dictée vocale**.
- **Skills** (fiches de savoir-faire) et **mémoire** (« souviens-toi que… »).

## Roblox Studio
- **Plugin Studio** intégré : synchro du code, captures d'écran, playtest, arbre et journaux.
- **Vérification de la map** : faces qui scintillent, objets qui flottent, passages trop étroits, trous…
- **Tests poussés** : scénarios rejouables, 1 à 4 joueurs, téléphone / tablette / console simulés.
- **Plusieurs places** dans un projet (lobby, niveaux) et modèle de projet « Jeu complet ».

## Assets
- **Bibliothèque** partagée entre tous les projets.
- **Onglet Assets** : brouillon, à valider, validé, révisions, publication sur Roblox.
- Génération : modèles 3D (Meshy), sons et musiques (ElevenLabs), images (OpenAI / Gemini).
- **Aperçu 3D** (Blender en arrière-plan), envoi vers Roblox en un clic.

## Aperçus avant Studio
- Interfaces sur 14 appareils simulés, effets visuels 3D, cinématiques, mécaniques jouables au clavier, animations de personnage.

## Confort
- Menu **Ctrl+K**, raccourcis, 5 thèmes, français et anglais, serveurs MCP personnalisés, mises à jour automatiques.`,
      },
      {
        id: 'prerequis',
        titre: 'Ce qu’il te faut à côté',
        resume: 'Les programmes et comptes utiles.',
        corps: `Lupo fonctionne sous **Windows**. Certaines fonctions demandent un programme ou un compte en plus. Rien n'est obligatoire d'un coup : l'assistant du premier lancement te guide.

## Indispensable pour les agents
- **Un compte Claude** (abonnement) avec **Claude Code officiel** installé sur le PC, ou **une clé API Anthropic**.
- **Node.js** : Lupo le détecte et propose de l'installer en un clic.

## Pour aller plus loin
- **Roblox Studio** : pour la synchro, les captures et les tests.
- **Blender** : aperçu 3D et envoi de modèles (Lupo le détecte, ou tu indiques son chemin dans les Réglages).
- **Une clé Roblox (Open Cloud)** : publier des assets, récupérer la map du jeu, publier des animations.
- **Clés de génération** (facultatives) : Meshy (3D), ElevenLabs (sons), OpenAI ou Gemini (images).`,
      },
      {
        id: 'glossaire',
        titre: 'Glossaire',
        resume: 'Les mots utilisés dans Lupo.',
        corps: `- **Agent** : une conversation avec une IA (Claude) qui travaille sur ton projet. Tu peux en avoir plusieurs en même temps.
- **Projet** : un dossier sur ton PC qui contient ton jeu (code, notes, assets).
- **Place** : un monde Roblox. Un jeu peut en avoir plusieurs (lobby, niveaux).
- **Synchro** : l'envoi automatique de ton code vers Roblox Studio.
- **Plugin Studio** : le petit programme de Lupo installé dans Roblox Studio.
- **Playtest** : un test du jeu lancé automatiquement dans Studio, avec un verdict RÉUSSI ou RATÉ.
- **Asset** : une image, un modèle 3D, un son ou une musique.
- **Bibliothèque** : le stock d'assets partagé entre tous tes projets.
- **Skill** : une fiche de savoir-faire que les agents peuvent lire.
- **Open Cloud** : l'accès officiel de Roblox pour publier des assets depuis un logiciel.
- **roblox-ts** : TypeScript pour Roblox, compilé en Luau.
- **Rojo** : ancien outil de synchro. Lupo le remplace par son plugin.
- **MCP** : un moyen de brancher des outils externes à un agent.`,
      },
    ],
  },
  {
    titre: 'Premiers pas',
    pages: [
      {
        id: 'installer',
        titre: 'Installer et mettre à jour',
        resume: 'Installation Windows et mises à jour automatiques.',
        corps: `## Installer
Lance l'installeur **Lupo-Setup-<version>.exe** : Lupo s'installe et se lance. Une version « dossier » (**Lupo.exe** dans un dossier décompressé) existe aussi, sans installation.

## Mises à jour
Au lancement, Lupo cherche une nouvelle version. S'il en trouve une, un écran avec une barre de progression la télécharge, puis Lupo redémarre dessus. Tu n'as rien à faire.

## Désinstaller
Désinstalle Lupo depuis les applications de Windows. Tes projets ne sont pas supprimés : ils sont dans les dossiers que tu as choisis.`,
      },
      {
        id: 'premier-lancement',
        titre: 'Premier lancement',
        resume: 'L’assistant qui prépare tes connexions.',
        corps: `Au tout premier lancement, un **assistant** te guide étape par étape. Tu peux passer ce que tu ne veux pas brancher maintenant.

## Les étapes
- **Stockage** : où Lupo range tes projets et ta bibliothèque d'assets.
- **IA** : connecter Claude (abonnement ou clé API).
- **Modélisation** : une IA de modèles 3D (Meshy) si tu en as une.
- **Sons**, **images** : ElevenLabs, OpenAI, Gemini, au choix.
- Chaque clé est **testée** par une petite requête pour être sûr qu'elle marche.

> Pour revoir l'assistant plus tard : **Réglages → Relancer l'assistant**.`,
      },
      {
        id: 'se-reperer',
        titre: 'Se repérer',
        resume: 'Les zones de la fenêtre.',
        corps: `## La barre du haut
- **Accueil** et un **onglet par projet ouvert** (glisse pour réordonner, la croix ferme le projet, le **+** ouvre ou crée un projet).
- **Rechercher… (Ctrl K)** : le menu des commandes.
- **Documentation** : cette documentation.
- **Triangle d'alerte** : le journal d'erreurs, affiché dans Lupo. Il clignote en rouge quand une nouvelle erreur est arrivée.
- **Roue dentée** : les Réglages.

## Dans un projet
- Sections **Agents** (l'écran de départ), **Jeu**, **Assets** et **Carte**.
- **Jeu** : le tableau de bord du jeu. État de Studio et du code, derniers tests (bouton **Rejouer les tests**), dernière vérification de la map, agents, assets à valider, versions, et une grande case « Que veux-tu ajouter au jeu ? » qui confie ta demande à un agent libre.
- À droite : **Fichiers** (l'arbre du projet, l'éditeur et les aperçus, **Ctrl+B**), **Notes**, **Bibliothèque**, **Versions**, **Roblox**. Le panneau Fichiers s'ouvre aussi tout seul quand tu cliques sur un fichier dans le chat ou qu'un agent te montre un modèle.
- En bas : la barre d'état avec le bouton **Synchro**, le **Terminal** (il s'ouvre sous la section affichée) et le voyant **Studio**.

## L'accueil
La liste de tes projets, avec un bouton pour en créer un nouveau ou ouvrir un dossier existant.`,
      },
      {
        id: 'premier-projet',
        titre: 'Premier projet',
        resume: 'Créer un projet et lancer un premier agent.',
        corps: `## Créer
Sur l'accueil, clique **Nouveau projet** (ou **Ctrl+N**), donne un nom et choisis le dossier. Lupo crée le dossier et le projet.

## Choisir un modèle
- **Jeu complet** (par défaut) : sauvegarde du joueur, console admin (touche **F2**), classement, remotes.
- **TypeScript** : une base vide.

## Premier agent
Ouvre la section **Agents**, écris ce que tu veux dans le chat (par exemple « ajoute un système de pièces ») et envoie. L'agent lit ton projet, écrit le code, et te demande ton accord quand il doit faire quelque chose d'important.

> Pour un projet existant : **Ouvrir un dossier…**.`,
      },
    ],
  },
  {
    titre: 'Les agents IA',
    pages: [
      {
        id: 'agents-connexion',
        titre: 'Connecter Claude',
        resume: 'Abonnement ou clé API.',
        corps: `Lupo propose deux façons de connecter Claude.

## Par abonnement
Lupo lance le **Claude Code officiel installé sur ton PC** (téléchargé depuis Anthropic). C'est lui qui se connecte à ton compte Claude : **Lupo ne voit ni ne copie jamais ton jeton**.

## Par clé API
Tu colles une clé API Anthropic. Elle est **chiffrée** sur ton PC.

## Changer de compte
**Réglages → Connexion à Claude → Se déconnecter** déconnecte le compte, pour en brancher un autre.`,
      },
      {
        id: 'agents-piloter',
        titre: 'Lancer et piloter',
        resume: 'Le chat, les autorisations, plusieurs agents.',
        corps: `## Le chat
Écris, envoie avec **Entrée** (**Maj+Entrée** pour aller à la ligne). **Échap** arrête l'agent qui travaille.

## Autorisations
Quand un agent veut faire une action sensible (lancer une commande, écrire hors du projet…), une **carte d'autorisation** apparaît : tu autorises ou tu refuses. Les autorisations de départ se règlent dans **Réglages → Agents**.

## Plusieurs agents
Le bouton **étincelle +** ajoute un agent. Chaque agent est une conversation séparée : 4 agents coûtent comme 4 conversations. Un indicateur dans l'en-tête montre l'état : **Prêt**, **Au travail**, **Attend ta réponse**, **Erreur**.

## Choix automatique
Lupo regarde chaque message avant de l'envoyer :
- une **question générale** (« c'est quoi un RemoteEvent ? ») reçoit une **réponse rapide** d'un modèle léger (Sonnet), sans outils : plus rapide et moins cher. L'agent la reçoit avec ton message suivant. Si la réponse demandait de regarder ton jeu, Lupo passe tout seul à l'agent ;
- tout le reste part à **l'agent complet**, avec un **effort** adapté : élevé pour un plan, un bug ou la sauvegarde, faible pour une petite retouche (couleur, texte). Dans le doute, c'est toujours l'agent complet.
- Sous une réponse rapide, **Passer à l'agent complet** renvoie la question à l'agent.
- Le bouton **+ d'effort** (à côté du modèle) donne un niveau d'effort en plus au prochain message seulement.
- **ChatGPT** : pas de réponse rapide, seulement l'effort. Faible pour une question simple, moyen pour une analyse ou un avis, élevé pour un plan, un équilibrage ou un bug. « Approfondis » ou « tu te trompes » monte d'un niveau, « en bref » le baisse. Jamais plus haut qu'élevé tout seul.
- Le modèle de l'agent ne change jamais : la conversation reste économique (cache gardé). Un effort choisi dans le menu du modèle passe avant l'effort automatique.
- Pour couper ou choisir Haiku : **Réglages → Agents → Connexion et agents → Choix automatique** (avec le bilan des 30 derniers jours).

## Minuteur du cache
L'en-tête affiche « Cache 59 min » : le temps pendant lequel la conversation reste économique. Il passe en orange à 5 minutes et affiche « Cache froid » à 0.

## Studio réservé
Un seul agent pilote Studio à la fois (captures, code, playtest). Les autres attendent leur tour, avec les badges **Studio** et **Studio occupé**.`,
      },
      {
        id: 'agents-pause',
        titre: 'Pause, historique et reprise',
        resume: 'Retrouver et reprendre tes conversations.',
        corps: `## Historique
Les conversations sont **gardées après avoir quitté Lupo**. Un volet à gauche du chat les liste : recherche, renommer, clic droit → **Supprimer**.

## Reprendre
Si une réponse a été coupée, le bouton **Reprendre** la relance.

## Pause de tous les agents
Tu peux mettre tous les agents en pause. Au lancement suivant, Lupo affiche **Session en pause trouvée** pour reprendre. **Mettre en pause et quitter** fait les deux d'un coup.

## Quitter pendant qu'un agent travaille
Une fenêtre te demande : quitter maintenant, attendre qu'ils aient fini, ou annuler.

## Nettoyage
**Réglages → Agents** permet d'effacer automatiquement les vieilles conversations (7 jours à 1 an).`,
      },
      {
        id: 'agents-equipes',
        titre: 'Équipes d’agents',
        resume: 'Plusieurs Claude avec des rôles, en un clic.',
        corps: `## Équipes d'agents
Dans le menu **➕**, une équipe lance plusieurs agents d'un coup, chacun avec un **rôle** (par exemple code, interface, assets).

## Trois chats ou plus : le mode Focus
Un ou deux chats restent en grand, les autres deviennent de petites **cartes** à droite (état, titre, dernière ligne). Un clic sur une carte l'affiche en grand ; l'**épingle** garde un chat à sa place. Le bouton orange **t'attend** mène à l'agent suivant qui a besoin de toi. L'icône à côté du menu **➕** revient à la grille.

## Diffuser les frappes
L'option **Diffuser les frappes** envoie ce que tu tapes à plusieurs agents en même temps.

Lupo code uniquement avec **Claude** : c'est lui qui a les skills et les outils de Lupo (captures de Studio, aperçus, tests…).`,
      },
      {
        id: 'agents-chat',
        titre: 'Pièces jointes, commandes et dictée',
        resume: 'Les petits plus du chat.',
        corps: `## Pièces jointes
Le **trombone**, le **glisser-déposer** ou **coller une image** ajoutent des fichiers. Les images sont envoyées à Claude, les autres fichiers par leur chemin.

Tu peux aussi **glisser une tuile de la Bibliothèque** dans le chat (image, son, musique, modèle…) et écrire « utilise ça pour… » : l'asset est copié dans le projet, et Claude l'utilise (s'il est déjà sur Roblox, avec son identifiant ; sinon il te demande de l'accepter, puis l'envoie sur Roblox).

## Commandes « / »
Tape **/** au début du message : un menu propose les commandes de l'agent (flèches, **Tab** ou **Entrée**, **Échap** pour fermer).

## Dictée vocale
Le **micro** (ou **Ctrl+Maj+Espace**) transcrit ta voix. Le moteur par défaut tourne **sur ton PC** (Whisper) : gratuit et illimité, avec un téléchargement la première fois. OpenAI et ElevenLabs sont possibles en option.`,
      },
      {
        id: 'agents-skills',
        titre: 'Skills et mémoire',
        resume: 'Le savoir-faire des agents et ce dont ils se souviennent.',
        corps: `## Skills
Les skills sont des **fiches** que les agents lisent quand elles servent : TypeScript pour Roblox, serveur sûr, interfaces, vérification, plan, modèles de jeux, monétisation, équilibrage, effets visuels, ressenti de jeu, animation procédurale, cinématiques, statistiques, diagnostic du jeu, miniatures et pubs, mises à jour et événements, aperçus… **Réglages → Agents** permet d'activer ou couper chacune, avec un onglet **Claude** et un onglet **ChatGPT** (choix séparés ; ChatGPT n'a que les fiches de conseil). Tu peux aussi en faire à partir d'une recette (**Assets → Recettes → En faire un skill**) : badge **perso**.

## Mémoire
Dis « **souviens-toi que…** » : l'agent l'écrit dans une note.
- **Pour ce projet** : \`Notes/Mémoire des agents.md\`.
- **Pour tous les projets** : réglable dans **Réglages → Agents**.
Dis « oublie… » pour retirer un souvenir. Si tu changes d'avis, l'agent **remplace** l'ancien. Ce qui est retiré reste dans \`Notes/Archives\`.

## Notes de conception
Les détails du jeu (prix, chiffres, règles) vont dans \`Notes/Conception\`, **une note par thème** : Tours, Économie, Vagues… Claude et ChatGPT les créent et les corrigent quand tu valides une décision. La mémoire garde 80 phrases au plus : quand elle se remplit, demande à un agent de **ranger la mémoire dans des notes par thème**.

**Leçons** : quand tu corriges un agent sur une erreur qui pourrait revenir, il note tout seul une règle (« Leçon : … ») dans la même note. Tous les prochains agents la respectent. Efface la ligne si elle ne te va pas.

## Suivi du jeu
La note \`Notes/Suivi du jeu.md\` dit **où en est le jeu**, ce qui reste à faire et les décisions déjà prises. Chaque nouvel agent, Claude ou ChatGPT, la lit en arrivant et la met à jour après un changement important : plus besoin de tout réexpliquer.

## Plusieurs agents en même temps
Lupo note les fichiers que chaque agent est en train de modifier. Au message suivant, les autres agents reçoivent cette liste et n'y touchent pas tant que le premier n'a pas fini.

## Consignes pour tous les agents
**Réglages → Agents** contient aussi un champ de consignes envoyées à chaque agent.

## Serveurs MCP
Tu peux brancher tes propres serveurs MCP (commande ou adresse web). Leurs outils demandent ton autorisation avant d'être utilisés.`,
      },
    ],
  },
  {
    titre: 'Roblox Studio',
    pages: [
      {
        id: 'studio-plugin',
        titre: 'Le plugin Studio',
        resume: 'Le lien entre Lupo et Roblox Studio.',
        corps: `Au lancement, Lupo installe son **plugin** dans Roblox Studio. C'est lui qui permet la synchro, les captures et les tests, **sans Rojo**.

## Se connecter
Ouvre une place dans Studio : le voyant **Studio** de la barre d'état s'allume. Le plugin ne tourne qu'en **mode édition**.

## Sécurité
Lupo et le plugin partagent un **jeton secret** : chaque échange est signé, et plus aucun ordre venant d'un autre programme n'est exécuté.

## Si Studio dit « plus à jour »
Après une mise à jour de Lupo, **ouvre une nouvelle place** (Fichier → Nouveau) pour charger le nouveau plugin.

> Un seul Lupo à la fois peut parler à Studio.`,
      },
      {
        id: 'studio-synchro',
        titre: 'La synchronisation du code',
        resume: 'Ton code arrive dans Studio tout seul.',
        corps: `Le bouton **Synchro** de la barre d'état envoie le code de ton projet dans Studio. Lupo compile ton TypeScript en arrière-plan et n'envoie **que le code qui compile**.

## Les états
- **Vert** : tout est à jour.
- **Rouge** : le code a des erreurs, rien n'est envoyé.
- **Orange** : des changements ont été faits **à la main dans Studio**. Un bouton **Remettre le code de Lupo** les écrase.

## Sécurité
Lupo ne relie un Studio qu'à la place de ton jeu, à une place que tu choisis, ou au seul Studio non publié. Si une place contient le code d'un autre projet, il te demande confirmation.

## Formats pris en charge
Scripts, \`.meta.json\`, \`.model.json\`, \`.csv\` (localisation), \`.rbxm\` et \`.rbxmx\`.`,
      },
      {
        id: 'studio-agents',
        titre: 'Captures et playtest',
        resume: 'Les agents voient et testent ton jeu.',
        corps: `Les agents ont des **outils Studio** :
- **Captures** et **rafales** d'images : ils voient la scène, éventuellement pendant un Play, avec du code pour déclencher une animation.
- **Arbre** et **journaux** de Studio.
- **Code** exécuté dans Studio.
- **Playtest** : lance le jeu, joue, et rend un verdict **RÉUSSI** ou **RATÉ**.

## Tests poussés
Des **scénarios** rejouables (\`Tests/*.scenario.json\`) simulent de vraies touches, clics, texte tapé, déplacements. Ils se jouent à 1 à 4 joueurs, sur téléphone, tablette ou console simulés, avec examen de l'interface et mesure des images par seconde.

> Pendant un test, ne touche pas à Studio. Pour les tests à plusieurs joueurs, Studio ouvre une fenêtre par joueur : laisse-les ouvertes, ne ferme pas les fenêtres.`,
      },
      {
        id: 'studio-map',
        titre: 'Vérifier la map',
        resume: 'Les défauts que Lupo repère tout seul.',
        corps: `L'outil de vérification examine la map d'une place et signale :
- **Faces superposées** qui scintillent, pièces en double.
- **Fentes de lumière** : murs, sols ou plafonds posés bout à bout sans se recouvrir.
- **Objets qui flottent**, pièces perdues ou libres.
- **Articulations cassées**.
- **Collisions** à juger et conseils de **performance**.
- **Déplacements du joueur** : passages trop étroits ou trop bas, trous dans le sol, escaliers trop hauts ou irréguliers, portes de moins de 7 studs de haut.
- **SpawnLocation** enfouie ou qui gêne les joueurs.

> Pour qu'une pièce soit ignorée, ajoute-lui l'attribut \`LupoIgnorer\`.`,
      },
      {
        id: 'studio-apercus',
        titre: 'Aperçus avant Studio',
        resume: 'Voir écrans, effets, cinématiques et mécaniques sans Studio.',
        corps: `Lupo sait montrer plusieurs choses **avant** de les envoyer dans Studio.

- **Écrans** (\`.model.json\`) sur 14 téléphones, tablettes et ordinateurs simulés : il détecte ce qui sort de l'écran, passe sous le bouton de saut ou est coupé.
- **Effets visuels 3D** : particules, rayons, traînées, lumières.
- **Cinématiques** (\`.cine.json\`) : vue Film (cadre 16:9, hors-champ assombri autour) ou vue libre. Chaque acteur a sa forme (personnage, traîneau, voiture, bateau, avion, animal, objet) ou son vrai modèle 3D, à la vraie taille. Le bouton **Repères** montre les noms, la direction du regard, les trajectoires et la taille d'un joueur. L'aperçu sert à juger la lisibilité (cadrage, rythme, échelle) ; le rendu final se regarde dans Studio.
- **Mécaniques** jouables au clavier (\`.meca.json\`).
- **Animations de personnage** (\`.anim.json\`) : mannequin R6 ou R15, lecture, vitesses, image par image. Le bouton **Mettre en jeu** publie l'animation.

Les agents ont leurs propres outils pour voir ces aperçus (**voir_ecran**, **voir_effet**, **voir_cinematique**, **voir_animation**) et corriger ce qui cloche.

### Écrans jouables
Les boutons d'un écran **marchent dans l'aperçu** : ils s'animent, jouent leur son et ouvrent ou ferment les menus (bouton Boutique, croix…). Le bouton ↺ remet l'écran comme au départ.

- **Alt + clic** sur un bouton (ou n'importe quel objet) ouvre un panneau à droite : taille, position, problèmes trouvés, **son** (une action de l'onglet Sons ou un id Roblox), **animation** au clic et au survol (s'enfonce, rebond, grossit, tremble…), **action** (ce que le bouton ouvre ou ferme), **apparence** (texte, couleurs, coins, contour, taille) et toutes les propriétés Roblox. Chaque changement est enregistré tout de suite.
- **Demander à l'agent** (en bas du panneau) : décris un changement pour cet objet, l'agent le fait.
- Quand un agent crée une interface, elle arrive dans **Assets → À valider** et dans le chat. Essaie-la, règle-la, puis **Accepter** : l'agent la branche dans le jeu (en Luau si ton projet est en Luau, sinon en TypeScript), avec les mêmes sons et animations que dans l'aperçu.`,
      },
      {
        id: 'studio-places',
        titre: 'Plusieurs places',
        resume: 'Lobby, niveaux : plusieurs mondes dans un projet.',
        corps: `Un jeu Roblox peut avoir plusieurs **places** (un lobby, des niveaux, un donjon). Dans un projet TypeScript, Lupo les range dans \`src/places/<Nom>\`.

- **Synchro par place** : chaque Studio reçoit le code de sa place. Des puces du menu Synchro te laissent choisir.
- **Place de départ** et numéro de chaque place, réglables.
- **Chercher les places du jeu** retrouve celles du jeu relié.
- Une **map par place** peut être récupérée depuis Roblox.
- Les outils des agents prennent un paramètre **place**.`,
      },
      {
        id: 'studio-publier',
        titre: 'Publier et relier un jeu',
        resume: 'Le jeu Roblox du projet et la publication.',
        corps: `## Relier ton jeu
Dans **Jeu Roblox**, colle le lien ou le numéro de ta place : Lupo retrouve le jeu et son nom. Il peut ensuite **récupérer la map** du jeu pour que les agents la voient. Cela demande une **clé Roblox (Open Cloud)** dans les Réglages.

## Publier façon Studio
Le panneau **Versions** propose **Publier** : Lupo vérifie que la synchro est à jour, tu publies dans Studio, puis tu cliques **J'ai publié** pour marquer la version d'une plume.

## Sauvegarde du joueur
La sauvegarde de données dans Studio exige une place **publiée** et l'option « Enable Studio Access to API Services ».`,
      },
    ],
  },
  {
    titre: 'Les assets',
    pages: [
      {
        id: 'assets-biblio',
        titre: 'La bibliothèque',
        resume: 'Des assets partagés entre tous les projets.',
        corps: `La **bibliothèque** est un stock partagé : images, modèles 3D, sons, musiques, scripts et autres. Ce qui y est rangé sert dans **tous tes projets**.

- Ajouter, modifier, supprimer un élément ; le **copier vers un projet**.
- **Miniatures** automatiques pour les modèles 3D.
- Les agents **cherchent d'abord** dans la bibliothèque avant de créer, et te montrent leurs propositions en **vignettes**.

La bibliothèque vit dans le dossier de stockage choisi au premier lancement.`,
      },
      {
        id: 'assets-inspirations',
        titre: 'Les Inspirations',
        resume: 'Tes exemples d’interfaces et de modèles 3D, rangés par genre.',
        corps: `L'onglet **Inspirations** (à côté du Radar) garde tes **exemples** : captures de boutiques, de menus ou de monstres que tu aimes dans d'autres jeux, et ce que tu as déjà fait dans tes jeux.

- **Ajouter une capture** : colle-la (**Ctrl+V**), glisse-la sur l'onglet, ou choisis un fichier. Donne un nom, le type (**Interface**, **Modèle 3D**, Autre) et le **genre** (Simulateur, Action, Tycoon, Obstacle, Combat, RPG, Horreur, Autre).
- **Note pour l'agent** : dis ce qui te plaît (les couleurs, la forme des cartes…).
- **Mes jeux** : les interfaces et modèles 3D faits dans tes projets (onglet Assets) y arrivent **tout seuls**. « Ajouter » les range dans un genre avec leurs vrais fichiers.

**Avant de créer une interface ou un modèle 3D, l'agent regarde obligatoirement tes Inspirations.** Il te montre une carte dans le chat : les exemples du **genre de ton jeu** d'abord, puis « Voir aussi les autres genres ». Tu choisis un exemple et :
- **Copier** : il le refait le plus fidèlement possible ;
- **Modifier** : pareil, avec les changements que tu écris ;
- **Réutiliser la base** : il garde la structure et le style pour faire autre chose (une boutique devient un menu de pets…) ;
- **✨ Créer une maquette** : décris ce que tu veux, ChatGPT (ou OpenAI / Gemini, selon tes services) le dessine : l'écran complet pour une interface, ou 4 vues de l'objet pour un modèle 3D. Tu peux la **refaire** ou la **corriger**, puis l'agent la reproduit dans l'onglet Images ou dans Blender. La maquette elle-même ne va jamais dans le jeu ;
- ou **Aucun : crée de zéro**.

Une capture n'est jamais copiée telle quelle dans le jeu : l'agent s'en sert de modèle et la refait. Le **genre du jeu** est déduit par l'agent au début de la création, d'après les jeux Roblox semblables. Les Inspirations sont rangées dans le dossier de stockage, dossier \`Inspirations\`.`,
      },
      {
        id: 'assets-style3d',
        titre: 'La direction artistique du jeu',
        resume: 'Une forme (Studs, Low poly, Voxel, Blocky, Cartoon) et un thème pour tout ce qui se voit : map, interfaces, modèles, monstres.',
        corps: `Chaque projet a **une direction artistique** (DA), pour que tout le jeu aille ensemble. Elle a deux parties :

**La forme**, c'est-à-dire la façon de construire :
- **Studs** : blocs à plots carrés en relief, le look Roblox classique (proposé par défaut) ;
- **Low poly** : formes simples à facettes, couleurs unies ;
- **Voxel** : petits cubes de couleur, comme du pixel art en 3D ;
- **Blocky** : blocs lisses aux bords arrondis, plastique façon Roblox ;
- **Cartoon** : formes rondes et gonflées, couleurs vives.

**Le thème**, c'est-à-dire l'ambiance : Moyen-âge, Fantasy, Futuriste, Espace, Bonbons, Horreur, Pirates, Nature, ou ce que tu écris toi-même (« ferme de citrouilles »). Un thème vient avec ses **couleurs** ; pour un thème écrit à la main, l'agent les choisit.

La forme et le thème s'appliquent à **tout** : la map (matériaux, couleurs, lumière), les interfaces (coins, contours, police, couleurs), les modèles 3D, les personnages et les monstres, les effets et les icônes. Un jeu Studs aura des boutons en blocs ; un jeu moyen-âge n'aura pas de menu futuriste.

**Choisir la DA** : la première fois qu'un agent va créer quelque chose de visible (map, interface, modèle…), une carte s'affiche dans le chat. Choisis la forme (le même coffre dans chaque style), puis un thème. Les outils de création de l'agent attendent ce choix. Avec **Surfer la vague**, l'agent propose une DA proche du jeu qui monte ; tu valides ou tu changes.

**Exceptions voulues** : sur la carte, « Ajouter une exception voulue » (ex. « boutique en néon futuriste »). Sans exception notée, l'agent te prévient quand une demande ne va pas avec la DA.

**Changer** : dis-le dans le chat (« passe le jeu en voxel », « change le thème pour pirates ») ; l'agent te remontre la carte ou change juste ce que tu demandes. Pour un seul modèle, la carte des exemples a **Seulement pour ce modèle**.

**Avec un exemple des Inspirations**, l'agent le **refait dans le style du jeu** (même forme, mêmes couleurs, règles du style). Coche **Garder le style de l'exemple** pour le refaire tel quel.

**Bouton Créer** (onglet Assets, IA Blender) : une ligne **Style** choisit le style du modèle ; par défaut celui du jeu. Le thème et les couleurs du jeu sont ajoutés tout seuls à la description (modèles Blender et images).

Le style Studs pose les plots en **texture avec relief** (pas en géométrie) : très peu de triangles. Les petites pièces restent lisses. Pour les **Parts de la map** (sol, murs, plateformes faits dans Studio), l'agent prépare un matériau **« Studs »** (MaterialVariant, mêmes plots, teinté par la couleur de la Part) : il envoie 2 petites images sur ton compte Roblox, une seule fois par projet.`,
      },
      {
        id: 'assets-onglet',
        titre: 'L’onglet Assets et la validation',
        resume: 'Brouillon, à valider, validé.',
        corps: `L'onglet **Assets** liste ce qui a été fabriqué **dans ton projet**.

## Les états
**Brouillon**, **À valider**, **Validé**, **Refusé**, **En cours**, **Échec**.

## Valider
Quand un agent a fini un asset, il te le propose : une carte apparaît dans le chat et dans l'onglet.
- **Accepter** : l'asset devient la version en service et part sur Roblox.
- **Refaire** : tu ajoutes une remarque et l'agent recommence.

> **Rien n'est envoyé sur Roblox sans ton accord.**

## Révisions
Chaque version est gardée. **Restaurer** remet une version validée précédente.

## Publication
Images, sons et modèles sont publiés par **Open Cloud** (clé Roblox requise).`,
      },
      {
        id: 'assets-creer',
        titre: 'Créer un asset',
        resume: 'Fabriquer sans passer par un agent, comparer, garder des recettes.',
        corps: `Le bouton **Créer** de l'onglet Assets fabrique un asset toi-même :
- miniature, icône, image (OpenAI ou Gemini) ;
- modèle 3D (Meshy ou Blender) ;
- bruitage, musique (ElevenLabs).

Le résultat est une révision **validée** mais **jamais publiée toute seule**. **Nouvelle version** repart d'un asset existant.

## Choisir l'IA
La ligne **IA utilisée** montre quelle IA va fabriquer l'asset : clique celle que tu veux (✓). Pour la 3D :
- **Meshy** : IA 3D en ligne, formes libres et textures réalistes, payée avec tes crédits Meshy ;
- **Blender** : Claude écrit un script et Blender construit le modèle sur ton PC (formes simples, couleurs unies). Tu gardes aussi le fichier .blend pour le retoucher.

## Clés de génération
Chaque génération utilise la clé du service correspondant, à entrer dans **Réglages → Services**. Une IA sans clé (ou Blender pas installé) est grisée.

## Prompts améliorés
Avant l'envoi à ChatGPT, OpenAI, Gemini, Meshy ou ElevenLabs, Lupo **réécrit ta demande** en un prompt précis, en anglais : sujet, décor, style et couleurs du jeu (direction artistique), lumière, cadrage selon l'usage (icône lisible en petit, miniature 16:9…) et ce qu'il faut éviter (texte, filigrane…). Tu écris simplement « une épée en or » ; ça prend quelques secondes de plus.
- Le prompt envoyé s'affiche dans le détail de l'asset (**Prompt envoyé**), sous ta consigne.
- Les agents en profitent aussi, et voient ce qui est parti vraiment.
- Une voix lit toujours ton texte exact. Les modèles **Blender** ne passent pas par là : Claude y écrit déjà un brief complet.
- Pour couper : **Réglages → Clés et génération → Améliorer les prompts**.

## Comparer
La ligne **Comparer** (×2 ou ×3) lance plusieurs versions d'un coup : Lupo écrit d'autres versions de ta consigne (cadrage, matière, lumière, ambiance ; même sujet et même style) et les fabrique côte à côte. Dans l'asset, **Choisir** garde la meilleure. Chaque version coûte comme une génération ; 2 au plus avec ChatGPT (lent) et Blender (lourd).

## Recettes
Une consigne qui a donné un beau résultat se garde : sur un asset **validé**, clique **Garder la recette**. Lupo remplace le sujet par **{sujet}** (« {sujet}, style cartoon brillant, contour épais ») et propose un nom ; corrige si besoin.
- Les recettes servent **dans tous tes jeux**. La direction artistique n'y est pas écrite : celle du jeu ouvert est ajoutée à chaque utilisation.
- **Créer → Recette** : choisis-en une, écris seulement le sujet (« un bouclier de glace »).
- **Assets → Recettes** : utiliser, renommer, changer la consigne, supprimer, revoir l'exemple.
- Les agents voient tes recettes et les prennent quand l'une correspond à la demande.

## En faire un skill
Sur une carte de **Assets → Recettes**, **En faire un skill** : Sonnet écrit une fiche pour tes agents à partir de la recette, de son exemple et des assets que tu as validés ou fait refaire avec (quand s'en servir, comment écrire le sujet, ce qui fait le style, quoi vérifier). Relis, corrige si besoin, puis **Garder le skill**.
- Le skill sert **dans tous tes jeux** et reste **sur ce PC** (jamais dans un projet).
- Il apparaît dans **Réglages → Agents → Outils et skills** avec le badge **perso** : interrupteur, crayon pour relire ou modifier, corbeille pour le supprimer.
- Il vaut pour les **nouveaux** agents. Sur la carte de la recette, **✓ Skill** le rouvre ; **Réécrire** le refait (par exemple après de nouveaux assets validés).`,
      },
      {
        id: 'assets-images',
        titre: 'L’éditeur d’images',
        resume: 'Icônes, miniatures, textures et images d’interface, à calques.',
        corps: `L'onglet **Images** du projet est un petit éditeur d'images à **calques**, pensé pour Roblox.

## Commencer
- **Nouvelle image** : choisis un format (icône de Game Pass, badge, icône du jeu, miniature, decal / texture, image d'interface). La taille est déjà la bonne et des **guides** montrent ce que Roblox coupera (cercle, coins arrondis, marges).
- **Ouvrir une image** : depuis le PC, la Bibliothèque, les assets du jeu ou les fichiers du projet. Tu peux aussi **glisser** une image ou la **coller** (Ctrl+V).
- **Mes images** : tes documents, rouverts avec tous leurs calques. Tout est enregistré automatiquement.

## Les outils
Sélection, main, recadrer, texte, rectangle, ellipse, polygone, étoile, pinceau, gomme, baguette magique et pipette (une lettre au clavier pour chacun). Molette = zoom, Espace + glisser = se déplacer, Ctrl+Z / Ctrl+Y = annuler / rétablir.

## Les calques
Couleurs unies ou **dégradés**, **plusieurs contours** (ex. blanc puis noir, comme les titres de jeux) et **plusieurs ombres ou lueurs** (bouton **+**), luminosité / contraste / saturation, **alignement** et repères magnétiques, **grouper**, **masques** (masque rond pour les icônes, ou le calque du dessus qui découpe celui du dessous). **Double-clic** sur un groupe pour choisir un de ses calques.

## Disposition auto et composants (comme Figma)
- **Disposition auto** (groupe choisi) : les calques du groupe se rangent tout seuls en **ligne**, en **colonne** ou en **grille**, avec un espace et une marge. Un rectangle dont le nom commence par **Fond** tout en bas du groupe s'agrandit autour. Dans l'écran Roblox, ça devient un \`UIListLayout\` / \`UIGridLayout\`.
- **Composant** : fais d'une carte (ou d'un bouton) un composant, puis crée des **instances** (bouton **+ Instance**, ou Ctrl+D). Change le composant : toutes les instances suivent. Chaque instance garde ses propres textes (prix, nom), modifiables dans son panneau.
- **États d'un bouton** (groupe dont le nom commence par **Bouton**) : section **États du bouton** → **+ Ajouter** un aspect **Survol**, **Appuyé**, **Désactivé** ou **Sélectionné** (une copie du bouton déjà un peu changée, que tu retouches). Choisir un état le montre sur la toile. Dans le jeu, il remplace l'aspect normal : survol et appui tout seuls, désactivé et sélectionné quand le code du jeu le décide. Dans l'aperçu de l'écran, passe la souris pour les voir ; **Alt + clic** sur le bouton → **État** pour choisir son état au départ.

## Créer, agrandir, vectoriser
- **✨ Générer** : décris une image, une IA (OpenAI ou Gemini, clé dans Réglages → Services) la crée et elle arrive en calque. Avec Gemini, tu peux partir du calque choisi (« la même en or »). Lupo améliore ta description avant l'envoi ; **Reprendre le dernier prompt envoyé** (sous la zone de texte) le remet pour le retoucher.
- **Agrandir ×2 / ×4** (calque d'image) : une IA sur ton PC rend une petite image nette en grand (5 Mo téléchargés une fois).
- **Vectoriser** : transforme une image en formes de couleur unie aux bords lisses (style dessin plat), redessinée nette en grand.

## Retirer le fond
Une IA **sur ton PC** (rien n'est envoyé en ligne) : **Rapide** (petit modèle de 5 Mo) ou **Haute qualité** (224 Mo téléchargés une seule fois, meilleur sur les bords).

## Spécial Roblox
- **Lisibilité** : ton image en petit, comme dans la liste des jeux.
- **Texture qui se répète** : 3 × 3 copies pour voir les raccords, et **Décaler de moitié** pour les retoucher.
- **9-slice** : prépare un bouton ou un cadre qui s'étire sans abîmer ses coins (\`ScaleType = Slice\`, \`SliceCenter\` copié pour toi).
- **Palette du projet** : les couleurs de ton jeu, partagées entre toutes les images.

## Terminer
**Enregistrer dans la Bibliothèque** range l'image en PNG ; coche **Envoyer sur Roblox** pour la publier aussi (clé Roblox requise). Le bouton d'export enregistre des PNG en **plusieurs tailles** sur ton PC.

Astuce pour l'écran Roblox : un calque ou un groupe dont le nom commence par **Bouton** (ou *Button*) devient un vrai bouton cliquable dans le jeu.

> Les agents se servent du même éditeur avec l'outil **retoucher_image** : retirer un fond, ajouter un texte ou un contour, fabriquer une icône, mais aussi dessiner un écran entier comme dans Figma (aligner, répartir, grouper, dupliquer, disposition auto, composants, masques, 9-slice, agrandir, vectoriser). Avec l'outil **image_vers_ecran** (il te demande l'autorisation), ils transforment ce dessin en écran Roblox, puis le vérifient sur téléphone et PC.`,
      },
      {
        id: 'assets-3d',
        titre: 'Aperçu 3D et envoi vers Roblox',
        resume: 'Voir un modèle, le régler, l’envoyer.',
        corps: `Ouvre un modèle (FBX, OBJ, glTF ou .blend) : Lupo utilise **Blender en arrière-plan** et affiche le résultat dans une vue 3D.

## Les panneaux
- **Apparence** : taille, couleurs, pièces.
- **Animations** : clips, frise, images clés.
- **Positions** : poignée de déplacement, X / Y / Z.
- **Infos** : limites de Roblox (triangles, etc.).

Tu peux faire une **capture** ou **exporter en .glb**. Tes réglages sont enregistrés dans \`<modèle>.lupo.json\` et appliqués à l'envoi.

## Envoyer vers Roblox
Un clic exporte en FBX (shaders cartoon « cuits » en textures) et l'envoie par Open Cloud. Un modèle déjà envoyé est **mis à jour** au lieu d'être recréé ; l'envoi pour un **groupe** est possible, et **Insérer dans Studio** le place devant la caméra.

> Le chemin de Blender se règle dans **Réglages → Système**.`,
      },
    ],
  },
  {
    titre: 'Ton projet',
    pages: [
      {
        id: 'projet-vit',
        titre: 'Où vit ton projet',
        resume: 'Les dossiers et les fichiers.',
        corps: `Un projet est un **dossier normal** sur ton PC. Tu peux l'ouvrir avec n'importe quel autre outil.

- \`src/\` : le code (\`server\`, \`client\`, \`shared\`).
- \`Notes/\` : tes notes en Markdown.
- \`Tests/\` : les scénarios de test.
- \`.logiciel/\` : ce que Lupo garde pour ce projet (versions, assets, conversations, captures, liaison avec Roblox).
- \`CLAUDE.md\` : les consignes lues par les agents.

La **liste des projets** est enregistrée par Lupo, et ses **réglages** sont dans \`%APPDATA%\\Lupo\`.`,
      },
      {
        id: 'projet-versions',
        titre: 'Versions et retour en arrière',
        resume: 'Revenir à un état précédent sans git.',
        corps: `Le panneau **Versions** garde l'historique de ton projet.

## Quand une version est créée
- À la **fin d'un tour d'agent**.
- Après **60 secondes de calme** quand tu modifies à la main.
- Quand tu **publies**.

## Que faire avec
- Voir l'**avant / après** de chaque fichier.
- **Revenir ici** : Lupo crée d'abord une version « Avant le retour en arrière », puis restaure. Rien n'est perdu.

Lupo garde les 50 dernières versions, plus celles que tu as publiées.`,
      },
      {
        id: 'projet-carte',
        titre: 'La carte du jeu et les Notes',
        resume: 'Voir l’architecture et garder ses idées.',
        corps: `## La carte
La section **Carte** dessine ton jeu **automatiquement** à partir de ton code. Les scripts sont rangés par **système** grâce à une étiquette en commentaire :

\`//@system Catégorie/Nom — description\`

Les liens entre systèmes (les \`import\`) sont dessinés. Tu peux **exporter** la carte en PNG ou en \`.canvas\`.

## Les Notes
Le panneau **Notes** lit les fichiers Markdown du dossier \`Notes/\` : créer, modifier, rechercher, images, aperçu en direct. Les agents lisent aussi ces notes.`,
      },
      {
        id: 'projet-modeles',
        titre: 'Les modèles de projet',
        resume: 'Le contenu du modèle « Jeu complet ».',
        corps: `Le modèle **Jeu complet** donne un jeu déjà organisé :
- **Sauvegarde du joueur** avec verrou contre les pertes.
- **Classement**.
- **Console admin** (touche **F2**) avec des commandes.
- **Remotes** déjà posés et sûrs.
- Gestion des **places** (lobby, niveaux).

Le modèle **TypeScript** est une base vide si tu préfères partir de zéro.`,
      },
    ],
  },
  {
    titre: 'Paramètres',
    pages: [
      {
        id: 'param-reglages',
        titre: 'Les Réglages',
        resume: 'Les quatre onglets.',
        corps: `Ouvre les Réglages avec la **roue dentée** ou **Ctrl+,**. Une recherche en haut aide à trouver un réglage.

- **Agents** : connexion à Claude, autorisations de départ, notifications, consignes pour tous, skills, mémoire, serveurs MCP, dictée, nettoyage des conversations.
- **Éditeur** : police, terminal, avec aperçu en direct.
- **Services** : clés Meshy, ElevenLabs, OpenAI, Gemini, Roblox (chacune testée).
- **Système** : thème, langue, taille de l'interface, chemin de Blender, relancer l'assistant.`,
      },
      {
        id: 'param-raccourcis',
        titre: 'Ctrl+K et raccourcis',
        resume: 'Aller vite au clavier.',
        corps: `## Le menu Ctrl+K
Il liste les commandes de Lupo, les fichiers (**Ctrl+P**), les projets ouverts et les **textes tout prêts** à coller dans le chat.

## Quelques raccourcis
- **Ctrl+/** : la liste complète
- **Ctrl+Tab** : projet suivant ; **Ctrl+1 … 9** : projet n°1 à 9 ; **Ctrl+0** : Accueil
- **Ctrl+N** : nouveau projet
- **Ctrl+Maj+A** : ajouter un agent
- **Ctrl+B** : panneau Fichiers ; **Ctrl+Maj+J** : section Jeu ; **Ctrl+Maj+G** : section Agents
- **Ctrl+Maj+E** : agent suivant qui t'attend ; **Ctrl+Maj+F** : agrandir le chat actif
- **Ctrl+S** : enregistrer
- **Ctrl+Maj+Espace** : dictée vocale`,
      },
      {
        id: 'param-apparence',
        titre: 'Thèmes et langue',
        resume: 'Apparence et confort.',
        corps: `## Thèmes
Cinq thèmes de couleurs : le thème d'origine (noir chaud et vert), **Nuit**, **Graphite**, **Prune**, **Forêt**. **Réglages → Système** ou **Ctrl+K** pour changer.

## Langue
Lupo existe en **français** et en **anglais**. Le changement est immédiat.

> Cette documentation est écrite en français pour l'instant.

## Taille
**Réglages → Système** règle la taille de l'interface.`,
      },
      {
        id: 'param-donnees',
        titre: 'Données sur le disque',
        resume: 'Où Lupo range ses fichiers.',
        corps: `- **Réglages** : \`%APPDATA%\\Lupo\\reglages.json\`. Les clés y sont **chiffrées** par Windows.
- **Journal d'erreurs** : \`%APPDATA%\\Lupo\\journal.log\`.
- **Dictée** : \`%APPDATA%\\Lupo\\dictee\\\` (moteur et modèle de voix).
- **Mémoire pour tous les projets** : \`%APPDATA%\\Lupo\\memoire.md\`.
- **Jeton du plugin Studio** : \`%LOCALAPPDATA%\\Lupo\\studio.jeton\`.
- **Plugin Studio** : \`%LOCALAPPDATA%\\Roblox\\Plugins\\Lupo.rbxmx\`.
- **Tes projets et ta bibliothèque** : dans le dossier choisi au premier lancement.`,
      },
    ],
  },
  {
    titre: 'Aide et dépannage',
    pages: [
      {
        id: 'aide-journal',
        titre: 'Le journal d’erreurs',
        resume: 'Retrouver ce qui s’est passé.',
        corps: `Le bouton **triangle d'alerte** ouvre le journal d'erreurs **dans Lupo**. Quand une **nouvelle erreur** arrive, il devient **rouge et clignote** jusqu'à ce que tu le cliques.

## La fenêtre
- La plus récente en haut, avec l'heure, le type (erreur, synchro, studio…) et l'origine (Lupo ou Interface).
- Les vraies erreurs sont en **rouge**, les avertissements en **orange**.
- Clique une ligne avec une flèche pour voir le détail complet.
- Les puces en haut filtrent par type.
- La fenêtre se met à jour toute seule si une erreur arrive pendant qu'elle est ouverte.

## Les boutons
- **Copier** : copie les entrées affichées, à coller quand tu demandes de l'aide.
- **Ouvrir le fichier** : ouvre le fichier texte brut.
- **Vider** : efface tout le journal.

Le fichier est \`%APPDATA%\\Lupo\\journal.log\` (l'ancien est gardé dans \`journal.old.log\`).`,
      },
      {
        id: 'aide-depannage',
        titre: 'Dépannage',
        resume: 'Les problèmes fréquents.',
        corps: `## L'agent ne répond pas
- Vérifie **Réglages → Agents → Connexion à Claude**.
- Vérifie que **Node.js** est détecté.
- Regarde le journal d'erreurs.
- Une limite d'utilisation de ton abonnement peut être atteinte : Lupo l'indique.

## Studio n'est pas relié
- Le voyant **Studio** reste éteint : ouvre une **nouvelle place** pour charger le plugin.
- Un seul Lupo peut parler à Studio. Ferme les autres.
- Un antivirus ou un VPN peut bloquer la connexion locale.

## Le bouton Synchro est rouge
Le code a une erreur de compilation. Lis le message : l'éditeur souligne l'erreur en rouge. Si le message parle de « TS6053 File not found », rouvre le projet.

## Une capture ou un test ne se lance pas
Un seul agent pilote Studio à la fois. Attends que l'autre ait fini.

## L'aperçu 3D ne marche pas
Vérifie le chemin de **Blender** dans **Réglages → Système**.

## Rien ne marche
Ferme Lupo, rouvre-le et regarde le journal d'erreurs.`,
      },
    ],
  },
];
