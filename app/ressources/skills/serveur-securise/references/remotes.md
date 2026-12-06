# Modèle : événements réseau en roblox-ts

## `src/shared/remotes.ts`
**Le modèle « Jeu complet » de Lupo a déjà ce fichier** : ajouter le nom dans `EVENEMENTS` (ou `FONCTIONS`), puis `remoteEvent("Nom")` / `remoteFunction("Nom")` des deux côtés. Ne pas en écrire un second.

Sans ce modèle, le créer ainsi (même API que le modèle) : une seule liste des noms, le serveur crée les remotes, le client les attend.

```ts
//@system Réseau/Remotes — événements entre le serveur et les joueurs
const RunService = game.GetService("RunService");
const ReplicatedStorage = game.GetService("ReplicatedStorage");

export const EVENEMENTS = ["AcheterObjet", "ProfilMisAJour"] as const;
export const FONCTIONS = [] as const;
export type NomEvenement = (typeof EVENEMENTS)[number];
export type NomFonction = (typeof FONCTIONS)[number];

function dossier(): Folder {
	if (RunService.IsServer()) {
		const existant = ReplicatedStorage.FindFirstChild("Remotes");
		if (existant && existant.IsA("Folder")) return existant;
		const d = new Instance("Folder");
		d.Name = "Remotes";
		d.Parent = ReplicatedStorage;
		return d;
	}
	return ReplicatedStorage.WaitForChild("Remotes") as Folder;
}

export function remoteEvent(nom: NomEvenement): RemoteEvent {
	const d = dossier();
	if (!RunService.IsServer()) return d.WaitForChild(nom) as RemoteEvent;
	const existant = d.FindFirstChild(nom);
	if (existant && existant.IsA("RemoteEvent")) return existant;
	const r = new Instance("RemoteEvent");
	r.Name = nom;
	r.Parent = d;
	return r;
}
// remoteFunction(nom: NomFonction) : même chose avec RemoteFunction.
```

## Côté serveur
`tropRapide` : la fonction de la section « Limite de débit » du SKILL.md, à mettre dans `src/server/limites.ts`. Profil : `Sauvegarde.modifier` du modèle « Jeu complet », sinon `profilDe` de [donnees.md](donnees.md).
```ts
//@system Boutique/Achats — vérifie et applique les achats
import { remoteEvent } from "shared/remotes";
import { PRIX } from "shared/config";
import { tropRapide } from "./limites";
import { profilDe } from "./donnees";

remoteEvent("AcheterObjet").OnServerEvent.Connect((joueur, idObjet) => {
	if (tropRapide(joueur, 0.5)) return;
	if (!typeIs(idObjet, "string")) return;
	const prix = PRIX[idObjet as keyof typeof PRIX] as number | undefined;
	if (prix === undefined) return; // objet inconnu
	const profil = profilDe(joueur);
	if (!profil || profil.pieces < prix) return;
	profil.pieces -= prix;
	profil.inventaire.push(idObjet);
	remoteEvent("ProfilMisAJour").FireClient(joueur, profil.pieces);
});
```

## Côté client
```ts
import { remoteEvent } from "shared/remotes";

remoteEvent("ProfilMisAJour").OnClientEvent.Connect((pieces) => {
	if (!typeIs(pieces, "number")) return;
	// mettre à jour l'affichage
});

export function acheter(id: string) {
	remoteEvent("AcheterObjet").FireServer(id);
}
```

Le client n'envoie que l'id. Le prix, l'argent et l'inventaire restent sur le serveur.
