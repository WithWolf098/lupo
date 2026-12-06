//@system Réseau/Remotes — liaisons entre le serveur et les joueurs

// Le serveur crée les remotes dans ReplicatedStorage.Remotes ; les clients les attendent.
// Ajouter un remote : un nom dans EVENEMENTS ou FONCTIONS, puis remoteEvent("Nom") / remoteFunction("Nom") des deux côtés.
// main.server.ts crée toute la liste au démarrage (dans chaque place) : un remote absent de la liste n'existe jamais.

const RunService = game.GetService("RunService");
const ReplicatedStorage = game.GetService("ReplicatedStorage");

export const EVENEMENTS = ["ProfilMisAJour"] as const;
export const FONCTIONS = ["EstAdmin", "CommandeAdmin"] as const;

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

export function remoteFunction(nom: NomFonction): RemoteFunction {
	const d = dossier();
	if (!RunService.IsServer()) return d.WaitForChild(nom) as RemoteFunction;
	const existant = d.FindFirstChild(nom);
	if (existant && existant.IsA("RemoteFunction")) return existant;
	const r = new Instance("RemoteFunction");
	r.Name = nom;
	r.Parent = d;
	return r;
}
