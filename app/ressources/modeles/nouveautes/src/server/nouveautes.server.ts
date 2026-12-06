//@system Annonces/Nouveautés — se souvient de la dernière fenêtre « Nouveautés » vue par chaque joueur

// Posé par Lupo (onglet Statistiques → Annonces). Le texte est dans `src/shared/nouveautes.json`, tenu par Lupo.
// Attribut du joueur `LupoNouveautesVue` = numéro de la dernière fenêtre vue (0 = aucune) ; le client la montre si elle est plus ancienne.

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const DataStoreService = game.GetService("DataStoreService");

const ATTRIBUT = "LupoNouveautesVue";

const [okMagasin, magasinTrouve] = pcall(() => DataStoreService.GetDataStore("LupoNouveautes"));
const magasin = okMagasin ? magasinTrouve : undefined;

const remote = new Instance("RemoteEvent");
remote.Name = "LupoNouveautes";
remote.Parent = ReplicatedStorage;

function arrivee(joueur: Player) {
	let vue = 0;
	if (magasin) {
		// Échec (Studio sans accès aux DataStores, panne) : 0 → la fenêtre s'affiche, ce n'est pas grave.
		const [ok, valeur] = pcall(() => magasin.GetAsync(tostring(joueur.UserId))[0]);
		if (ok && typeIs(valeur, "number")) vue = valeur;
	}
	if (joueur.Parent) joueur.SetAttribute(ATTRIBUT, vue);
}

Players.PlayerAdded.Connect(arrivee);
for (const joueur of Players.GetPlayers()) task.spawn(arrivee, joueur);

remote.OnServerEvent.Connect((joueur, version) => {
	if (!typeIs(version, "number") || version !== version || version < 1 || version > 1e6 || version % 1 !== 0) return;
	const vue = joueur.GetAttribute(ATTRIBUT);
	if (typeIs(vue, "number") && vue >= version) return;
	joueur.SetAttribute(ATTRIBUT, version);
	if (magasin) task.spawn(() => pcall(() => magasin.SetAsync(tostring(joueur.UserId), version)));
});
