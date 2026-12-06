//@system Données/Démarrage — prépare le serveur au lancement du jeu
import { Config } from "shared/config";
import { placeActuelle } from "shared/places";
import { EVENEMENTS, FONCTIONS, remoteEvent, remoteFunction } from "shared/remotes";
import { Admin } from "./admin/Admin";
import { Classement } from "./donnees/Classement";
import { Sauvegarde } from "./donnees/Sauvegarde";

// Tous les remotes existent dès le départ, dans chaque place : sinon un client attendrait à l'infini
// un remote que le serveur de cette place ne crée jamais (WaitForChild sans fin).
for (const nom of EVENEMENTS) remoteEvent(nom);
for (const nom of FONCTIONS) remoteFunction(nom);

Sauvegarde.demarrer();
Classement.demarrer();
Admin.demarrer();

const place = placeActuelle();
print(`[${Config.NomDuJeu}] Serveur prêt${place !== undefined ? ` (place ${place})` : ""}`);
