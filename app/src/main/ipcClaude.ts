import { serviceMaquette, texteMaquette } from './maquettes';
import { ipcMain } from 'electron';
import * as path from 'node:path';
import { estCinematique, estModeleJson } from '../shared/api';
import type { Conversation, ConversationsOuvertes, ImageJointe, ModePermission, ReponsePermission } from '../shared/api';
import { SessionClaude, redigerFicheHaiku } from './claude';
import { capturerStudio } from './captureStudio';
import { arbreStudio, codeStudio, logsStudio, playtestStudio, verifierMapStudio } from './outilsStudio';
import { avecStudio, libererStudio, nomAgentStudio } from './reservationStudio';
import {
  apercuAgents,
  chercherConversations,
  ecrireConversation,
  ecrireFiche,
  ecrireOuvertes,
  lireConversation,
  lireOuvertes,
  listeConversations,
  renommerConversation,
  supprimerConversation,
} from './conversations';
import { memoirePourConsignes, oublier, retenir } from './memoire';
import { conceptionPourConsignes } from './notesConception';
import { suiviPourConsignes } from './suivi';
import { annulerRoutage, bilanRoutage, noterCorrection, routerMessage } from './routage';
import { fichiersDesAutres, noterOutilFichier, oublierFichiersAgent } from './fichiersAgents';
import { debutFabrication, demanderValidation, finFabrication } from './assets';
import { clesServicesEnv, ecrireReglagesFichier, lireReglagesFichier, prefsDe } from './reglages';
import { binaireClaude, envClaude } from './compteClaude';
import { estEcranFichier, montrerModele, rendreApercu, voirAnimation } from './apercusAgents';
import { ecrireDansService, envoyerImageEcran, imageVersEcran, retoucherImage } from './images';
import { animerUi } from './animationsUi';
import { exemplesPourAgent, importerDocExemple } from './ipcInspirations';
import { definirGenreProjet, genreDuProjet } from './inspirations';
import { appliquerChoixStyle, optionsStyles, preparerMateriauStuds, styleDuProjet } from './styles3d';
import { daDuProjet, modifierDa } from './da';
import { ressource } from './chemins';
import { agentsOccupes, cleSession, envoyer, etat, fermerSession, imageEnDataUrl, projetOuvert, sessions } from './etat';

export function brancherIpcClaude(): void {
  const h = ipcMain.handle.bind(ipcMain);

  // Claude : un processus par agent et par projet (« principal » = l'agent du panneau Code)
  h(
    'claude:envoyer',
    async (
      _e,
      chemin: string,
      agent: string,
      texte: string,
      mode: ModePermission,
      modele: string,
      reprendre?: string,
      effort?: string,
      images?: ImageJointe[],
      role?: string,
      fourche?: string,
    ) => {
      const projet = projetOuvert(chemin);
      const cle = cleSession(chemin, agent);
      let s = sessions.get(cle);
      if (!s) {
        const nouvelle: SessionClaude = new SessionClaude({
          cwd: projet,
          mode,
          modele,
          effort,
          env: envClaude(),
          cles: clesServicesEnv(lireReglagesFichier()),
          binaire: binaireClaude(),
          plugin: etat.pluginSkills,
          consignes: prefsDe(lireReglagesFichier()).instructions,
          langue: prefsDe(lireReglagesFichier()).langue,
          serveursMcp: prefsDe(lireReglagesFichier()).serveursMcp,
          role: typeof role === 'string' ? role.slice(0, 6000) : undefined,
          memoire: {
            consignes: () => memoirePourConsignes(projet) + conceptionPourConsignes(projet) + suiviPourConsignes(projet),
            retenir: (portee, texte, remplace) => retenir(portee, projet, texte, remplace),
            oublier: (portee, texte) => oublier(portee, projet, texte),
          },
          exemples: {
            lister: (type, texte) => exemplesPourAgent(projet, type, texte),
            importerDoc: (ex) => importerDocExemple(projet, ex),
            genre: () => genreDuProjet(projet),
            definirGenre: (g) => definirGenreProjet(projet, g),
            style: () => styleDuProjet(projet),
            styles: () => optionsStyles(ressource('styles3d')),
            choisirStyle: (choix, avecExemple) => appliquerChoixStyle(projet, choix, avecExemple),
            serviceMaquette: () => serviceMaquette(),
            texteMaquette: (type, objet, id) => texteMaquette(projet, type, objet, id),
            da: () => daDuProjet(projet),
            modifierDa: (c) => modifierDa(projet, c),
          },
          reprendre,
          // « Repartir d'ici » : seulement avec une session à reprendre, et un uuid de message valide.
          fourche: reprendre && typeof fourche === 'string' && /^[0-9a-f-]{36}$/i.test(fourche) ? fourche : undefined,
          montrerModele: (f) => montrerModele(chemin, f, nomAgentStudio(agent)),
          voirAnimation: (f, o) => voirAnimation(projet, f, o),
          retoucherImage: (a) => retoucherImage(projet, a),
          imageVersEcran: (a) => imageVersEcran(projet, a),
          animerUi: (a) => animerUi(projet, a),
          materiauStuds: () =>
            preparerMateriauStuds(
              ressource('styles3d'),
              (octets, nom) => envoyerImageEcran(projet, octets, nom),
              (nom, json) => ecrireDansService(projet, 'MaterialService', nom, json),
            ),
          voirApercu: (genre, f, o) =>
            rendreApercu(genre, projet, f, o, (abs) =>
              genre === 'ecran' || genre === 'animation_ui'
                ? estEcranFichier(abs)
                  ? null
                  : 'voir_ecran lit un .model.json dont la racine est un ScreenGui (ou une Frame, ou un dossier de ScreenGui).'
                : genre === 'effet'
                  ? estModeleJson(abs)
                    ? null
                    : 'voir_effet lit un .model.json (ParticleEmitter, Beam, Trail, lumières…).'
                  : estCinematique(abs)
                    ? null
                    : 'voir_cinematique lit un fichier .cine.json.',
            ),
          // Captures, code et playtest pilotent Studio : un agent à la fois (les autres attendent leur tour).
          // Arbre et sortie ne font que lire : pas de réservation.
          capturerStudio: (o) => avecStudio(projet, agent, () => capturerStudio(projet, o, path.join(projet, '.logiciel', 'captures'))),
          outilsStudio: {
            arbre: (o) => arbreStudio(projet, o),
            logs: (o) => logsStudio(projet, o),
            verifierMap: (o) => verifierMapStudio(projet, o), // ne fait que lire : pas de réservation
            code: (code, delai, place) => avecStudio(projet, agent, () => codeStudio(projet, code, delai, place)),
            playtest: (o) => avecStudio(projet, agent, () => playtestStudio(projet, o)),
          },
          assets: {
            debut: (o) => debutFabrication(projet, { ...o, qui: nomAgentStudio(agent) }),
            fin: (id, n, r) => finFabrication(projet, id, n, r),
            demander: (o, signal, emettre) => demanderValidation(projet, o, { signal, emettre, qui: nomAgentStudio(agent) }),
          },
          ajouterBibliotheque: (fichiers, type, source, tags) => {
            try {
              const ajoutes = fichiers.map((f) => etat.bibli.ajouter(f, { type, source, tags }));
              return `Rangé dans la bibliothèque : ${ajoutes.map((a) => `« ${a.nom} » (asset_id ${a.id})`).join(', ')}.`;
            } catch (e) {
              return `Pas pu ranger dans la bibliothèque : ${(e as Error).message}`;
            }
          },
          vignette: (o) => {
            if (o.image) return imageEnDataUrl(o.image);
            const a = o.asset_id ? etat.bibli.lire().find((x) => x.id === o.asset_id) : undefined;
            if (!a) return;
            return imageEnDataUrl(etat.bibli.absolu(a.miniature ?? a.fichier));
          },
          emettre: (ev) => {
            if (sessions.get(cle) !== nouvelle) return; // conversation fermée entre-temps
            if (ev.t === 'arrete') sessions.delete(cle);
            if (ev.t === 'outil') noterOutilFichier(projet, agent, ev.nom, ev.entree);
            if ((ev.t === 'fin' && !ev.suite) || ev.t === 'erreur' || ev.t === 'arrete') {
              agentsOccupes.delete(cle);
              libererStudio(projet, agent); // fin du tour : Studio passe au suivant
              oublierFichiersAgent(projet, agent); // ses fichiers sont libres pour les autres agents
            }
            envoyer('claude:ev', chemin, agent, ev);
          },
        });
        sessions.set(cle, nouvelle);
        s = nouvelle;
        await s.demarrer();
      } else if (!agentsOccupes.has(cle) && (effort ?? '') !== s.effortActuel) {
        // Effort choisi pour ce message (choix automatique, « + d'effort ») : appliqué entre deux tours seulement,
        // un message glissé pendant un tour garde l'effort du tour. Le cache du prompt est gardé (modèles 5.5).
        await s.changerEffort(effort ?? '').catch((e) => console.error('[routage] effort refusé :', e));
      }
      agentsOccupes.add(cle);
      // Plusieurs agents dans le projet : l'agent apprend quels fichiers les autres modifient en ce moment.
      s.envoyer(fichiersDesAutres(projet, agent, nomAgentStudio) + texte, images);
    },
  );
  h('claude:interrompre', (_e, chemin: string, agent: string) => sessions.get(cleSession(chemin, agent))?.interrompre());
  h('claude:fermer', (_e, chemin: string, agent: string) => fermerSession(chemin, agent));
  h('claude:mode', (_e, chemin: string, agent: string, mode: ModePermission) => sessions.get(cleSession(chemin, agent))?.changerMode(mode));
  h('claude:modele', async (_e, chemin: string, agent: string, modele: string) => {
    if (agent === 'principal') ecrireReglagesFichier({ ...lireReglagesFichier(), modele });
    await sessions.get(cleSession(chemin, agent))?.changerModele(modele);
  });
  h('claude:effort', (_e, chemin: string, agent: string, effort: string) => sessions.get(cleSession(chemin, agent))?.changerEffort(effort));
  // Choix automatique (voie rapide ou agent complet, effort) : rien ne touche la session de l'agent.
  h('routage:message', (_e, chemin: string, agent: string, m: { texte: string; historique: string; jointes: boolean; dernierAgent?: string }) =>
    routerMessage({
      cle: cleSession(chemin, agent),
      projet: projetOuvert(chemin),
      texte: String(m?.texte ?? '').slice(0, 20_000),
      historique: String(m?.historique ?? '').slice(-8000),
      jointes: !!m?.jointes,
      dernierAgent: typeof m?.dernierAgent === 'string' ? m.dernierAgent.slice(-2000) : undefined,
    }),
  );
  h('routage:annuler', (_e, chemin: string, agent: string) => annulerRoutage(cleSession(chemin, agent)));
  h('routage:correction', (_e, texte: string) => noterCorrection(String(texte ?? '')));
  h('routage:bilan', (_e, jours?: number) => bilanRoutage(typeof jours === 'number' && jours > 0 ? Math.min(365, jours) : 30));
  ipcMain.on('claude:permission', (_e, chemin: string, agent: string, r: ReponsePermission) => sessions.get(cleSession(chemin, agent))?.repondre(r));

  // Historique des conversations
  h('conv:liste', (_e, chemin: string) => listeConversations(projetOuvert(chemin)));
  h('conv:lire', (_e, chemin: string, id: string) => lireConversation(projetOuvert(chemin), id));
  h('conv:ecrire', (_e, chemin: string, c: Conversation) => ecrireConversation(projetOuvert(chemin), c));
  h('conv:supprimer', (_e, chemin: string, id: string) => supprimerConversation(projetOuvert(chemin), id));
  h('conv:ecrireFiche', (_e, chemin: string, id: string, texte: string) => ecrireFiche(projetOuvert(chemin), id, texte));
  h('claude:fiche', (_e, chemin: string, transcription: string) =>
    redigerFicheHaiku({ cwd: projetOuvert(chemin), env: envClaude(), binaire: binaireClaude(), transcription: String(transcription) }),
  );
  h('conv:renommer', (_e, chemin: string, id: string, titre: string) => renommerConversation(projetOuvert(chemin), id, titre));
  h('conv:chercher', (_e, chemin: string, texte: string) => chercherConversations(projetOuvert(chemin), texte));
  h('conv:ouvertes', (_e, chemin: string) => lireOuvertes(projetOuvert(chemin)));
  // Projet fermé accepté s'il est dans la liste des projets : on ne lit que les noms des agents.
  h('conv:apercu', (_e, chemin: string) => {
    const p = etat.registre.lire().find((x) => x.chemin === chemin);
    if (!p) throw new Error('Projet inconnu');
    return apercuAgents(p.chemin);
  });
  h('conv:ecrireOuvertes', (_e, chemin: string, o: ConversationsOuvertes) => ecrireOuvertes(projetOuvert(chemin), o));
}
