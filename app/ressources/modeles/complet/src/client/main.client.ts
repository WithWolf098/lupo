//@system Données/Démarrage — prépare le joueur à son arrivée
import { Config } from "shared/config";
import { ConsoleAdmin } from "./admin/ConsoleAdmin";
import { ProfilClient } from "./profil";

ConsoleAdmin.demarrer();

ProfilClient.surChangement((profil) => {
	// Brancher ici l'interface du joueur (pièces, niveau…) : profil.pieces, profil.niveau…
	print(`[${Config.NomDuJeu}] ${profil.pieces} pièces, niveau ${profil.niveau}`);
});

print(`[${Config.NomDuJeu}] Client prêt`);
