//@system Annonces/Nouveautés — fenêtre « Nouveautés » montrée une fois par mise à jour

// Posé par Lupo (onglet Statistiques → Annonces). Le texte vient de `src/shared/nouveautes.json`, tenu par Lupo :
// ne pas l'écrire à la main. Le joueur voit la fenêtre à sa première arrivée après une mise à jour, puis plus.

const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const TweenService = game.GetService("TweenService");
const GuiService = game.GetService("GuiService");
const UserInputService = game.GetService("UserInputService");

interface Nouveautes {
	version?: number;
	titre?: string;
	lignes?: string[];
	bouton?: string;
}

const ATTRIBUT = "LupoNouveautesVue";
const joueur = Players.LocalPlayer;

function lire(): Nouveautes | undefined {
	const module = ReplicatedStorage.WaitForChild("TS", 10)?.FindFirstChild("nouveautes");
	if (!module || !module.IsA("ModuleScript")) return undefined;
	const [ok, contenu] = pcall(require, module);
	return ok && typeIs(contenu, "table") ? (contenu as Nouveautes) : undefined;
}

function texte(parent: Instance, valeur: string, taille: number, gras: boolean, ordre: number): TextLabel {
	const l = new Instance("TextLabel");
	l.BackgroundTransparency = 1;
	l.Size = new UDim2(1, 0, 0, 0);
	l.AutomaticSize = Enum.AutomaticSize.Y;
	l.Font = gras ? Enum.Font.GothamBold : Enum.Font.Gotham;
	l.TextSize = taille;
	l.TextColor3 = gras ? Color3.fromRGB(245, 239, 228) : Color3.fromRGB(214, 206, 192);
	l.TextWrapped = true;
	l.TextXAlignment = Enum.TextXAlignment.Left;
	l.Text = valeur;
	l.LayoutOrder = ordre;
	l.Parent = parent;
	return l;
}

function afficher(n: Nouveautes, version: number) {
	const gui = new Instance("ScreenGui");
	gui.Name = "LupoNouveautes";
	gui.ResetOnSpawn = false;
	gui.IgnoreGuiInset = true;
	gui.DisplayOrder = 50;
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;

	const fond = new Instance("Frame");
	fond.Size = UDim2.fromScale(1, 1);
	fond.BackgroundColor3 = new Color3(0, 0, 0);
	fond.BackgroundTransparency = 1;
	fond.Parent = gui;

	const carte = new Instance("Frame");
	carte.AnchorPoint = new Vector2(0.5, 0.5);
	carte.Position = UDim2.fromScale(0.5, 0.5);
	carte.Size = new UDim2(0.88, 0, 0, 0);
	carte.AutomaticSize = Enum.AutomaticSize.Y;
	carte.BackgroundColor3 = Color3.fromRGB(28, 25, 22);
	carte.Parent = fond;
	const limite = new Instance("UISizeConstraint");
	limite.MaxSize = new Vector2(420, math.huge);
	limite.Parent = carte;
	const coin = new Instance("UICorner");
	coin.CornerRadius = new UDim(0, 14);
	coin.Parent = carte;
	const bord = new Instance("UIStroke");
	bord.Color = Color3.fromRGB(70, 63, 55);
	bord.Thickness = 1;
	bord.Parent = carte;
	const marge = new Instance("UIPadding");
	for (const c of ["PaddingTop", "PaddingBottom", "PaddingLeft", "PaddingRight"] as const) marge[c] = new UDim(0, 20);
	marge.Parent = carte;
	const liste = new Instance("UIListLayout");
	liste.SortOrder = Enum.SortOrder.LayoutOrder;
	liste.Padding = new UDim(0, 10);
	liste.Parent = carte;
	const echelle = new Instance("UIScale");
	echelle.Scale = 0.92;
	echelle.Parent = carte;

	texte(carte, n.titre !== undefined && n.titre !== "" ? n.titre : "What's new", 22, true, 0);
	let ordre = 1;
	for (const ligne of n.lignes ?? []) {
		texte(carte, `•  ${ligne}`, 16, false, ordre);
		ordre += 1;
	}

	const bouton = new Instance("TextButton");
	bouton.Size = new UDim2(1, 0, 0, 44);
	bouton.BackgroundColor3 = Color3.fromRGB(88, 170, 96);
	bouton.AutoButtonColor = true;
	bouton.Font = Enum.Font.GothamBold;
	bouton.TextSize = 18;
	bouton.TextColor3 = Color3.fromRGB(18, 16, 14);
	bouton.Text = n.bouton !== undefined && n.bouton !== "" ? n.bouton : "OK";
	bouton.LayoutOrder = ordre + 1;
	bouton.Parent = carte;
	const coinBouton = new Instance("UICorner");
	coinBouton.CornerRadius = new UDim(0, 10);
	coinBouton.Parent = bouton;

	gui.Parent = joueur.WaitForChild("PlayerGui");
	const info = new TweenInfo(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
	TweenService.Create(fond, info, { BackgroundTransparency: 0.45 }).Play();
	TweenService.Create(echelle, info, { Scale: 1 }).Play();
	if (UserInputService.GamepadEnabled) GuiService.SelectedObject = bouton;

	let ferme = false;
	bouton.Activated.Connect(() => {
		if (ferme) return;
		ferme = true;
		const remote = ReplicatedStorage.FindFirstChild("LupoNouveautes");
		if (remote && remote.IsA("RemoteEvent")) remote.FireServer(version);
		if (GuiService.SelectedObject === bouton) GuiService.SelectedObject = undefined;
		gui.Destroy();
	});
}

task.spawn(() => {
	const n = lire();
	const version = n?.version;
	if (!n || !typeIs(version, "number") || version < 1 || (n.lignes ?? []).size() === 0) return;
	// Le serveur lit la dernière fenêtre vue (DataStore) puis pose l'attribut.
	let vue = joueur.GetAttribute(ATTRIBUT);
	const debut = os.clock();
	while (vue === undefined && os.clock() - debut < 20) {
		task.wait(0.25);
		vue = joueur.GetAttribute(ATTRIBUT);
	}
	if (!typeIs(vue, "number") || vue >= version) return;
	task.wait(2); // laisser le jeu finir d'apparaître
	afficher(n, version);
});
