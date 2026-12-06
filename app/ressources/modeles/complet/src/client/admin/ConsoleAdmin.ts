//@system Admin/Console — fenêtre de la console admin, ouverte avec F2 (admins seulement)

import { Config } from "shared/config";
import { remoteFunction } from "shared/remotes";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");

const MAX_LIGNES = 200;
const COULEURS = {
	fond: Color3.fromRGB(20, 18, 16),
	bord: Color3.fromRGB(70, 64, 58),
	texte: Color3.fromRGB(237, 230, 220),
	attenue: Color3.fromRGB(150, 142, 132),
	ok: Color3.fromRGB(120, 210, 140),
	erreur: Color3.fromRGB(240, 110, 100),
};

interface Resultat {
	ok: boolean;
	message: string;
}

function creer<T extends keyof CreatableInstances>(classe: T, proprietes: Partial<WritableInstanceProperties<CreatableInstances[T]>>, parent?: Instance): CreatableInstances[T] {
	const i = new Instance(classe);
	for (const [k, v] of pairs(proprietes as Record<string, unknown>)) (i as unknown as Record<string, unknown>)[k] = v;
	if (parent) i.Parent = parent;
	return i;
}

function construire(): void {
	const joueur = Players.LocalPlayer;
	const gui = creer("ScreenGui", { Name: "ConsoleAdmin", ResetOnSpawn: false, DisplayOrder: 100, Enabled: false, ZIndexBehavior: Enum.ZIndexBehavior.Sibling });

	const cadre = creer(
		"Frame",
		{
			Name: "Cadre",
			AnchorPoint: new Vector2(0.5, 0),
			Position: new UDim2(0.5, 0, 0, 12),
			Size: new UDim2(0.6, 0, 0, 320),
			BackgroundColor3: COULEURS.fond,
			BackgroundTransparency: 0.08,
		},
		gui,
	);
	creer("UISizeConstraint", { MinSize: new Vector2(300, 200), MaxSize: new Vector2(760, 420) }, cadre);
	creer("UICorner", { CornerRadius: new UDim(0, 10) }, cadre);
	creer("UIStroke", { Color: COULEURS.bord, Thickness: 1 }, cadre);
	creer("UIPadding", { PaddingTop: new UDim(0, 8), PaddingBottom: new UDim(0, 8), PaddingLeft: new UDim(0, 10), PaddingRight: new UDim(0, 10) }, cadre);

	creer(
		"TextLabel",
		{
			Name: "Titre",
			Size: new UDim2(1, 0, 0, 18),
			BackgroundTransparency: 1,
			Font: Enum.Font.GothamBold,
			TextSize: 14,
			TextColor3: COULEURS.attenue,
			TextXAlignment: Enum.TextXAlignment.Left,
			Text: `Console admin · ${Config.ToucheConsole.Name} pour fermer · « aide » pour la liste`,
		},
		cadre,
	);

	const sortie = creer(
		"ScrollingFrame",
		{
			Name: "Sortie",
			Position: new UDim2(0, 0, 0, 24),
			Size: new UDim2(1, 0, 1, -64),
			BackgroundTransparency: 1,
			BorderSizePixel: 0,
			ScrollBarThickness: 6,
			ScrollBarImageColor3: COULEURS.bord,
			CanvasSize: new UDim2(0, 0, 0, 0),
			AutomaticCanvasSize: Enum.AutomaticSize.Y,
		},
		cadre,
	);
	creer("UIListLayout", { SortOrder: Enum.SortOrder.LayoutOrder, Padding: new UDim(0, 2) }, sortie);

	const saisie = creer(
		"TextBox",
		{
			Name: "Saisie",
			AnchorPoint: new Vector2(0, 1),
			Position: new UDim2(0, 0, 1, 0),
			Size: new UDim2(1, 0, 0, 32),
			BackgroundColor3: Color3.fromRGB(32, 29, 26),
			Font: Enum.Font.Code,
			TextSize: 16,
			TextColor3: COULEURS.texte,
			PlaceholderText: "Tape une commande… (aide)",
			PlaceholderColor3: COULEURS.attenue,
			TextXAlignment: Enum.TextXAlignment.Left,
			ClearTextOnFocus: false,
			Text: "",
		},
		cadre,
	);
	creer("UICorner", { CornerRadius: new UDim(0, 6) }, saisie);
	creer("UIPadding", { PaddingLeft: new UDim(0, 8), PaddingRight: new UDim(0, 8) }, saisie);

	let numero = 0;
	const lignes: TextLabel[] = [];
	function ecrire(texte: string, couleur: Color3): void {
		numero += 1;
		lignes.push(
			creer(
				"TextLabel",
				{
					Name: `L${numero}`,
					LayoutOrder: numero,
					Size: new UDim2(1, -8, 0, 0),
					AutomaticSize: Enum.AutomaticSize.Y,
					BackgroundTransparency: 1,
					Font: Enum.Font.Code,
					TextSize: 14,
					TextColor3: couleur,
					TextWrapped: true,
					TextXAlignment: Enum.TextXAlignment.Left,
					Text: texte,
				},
				sortie,
			),
		);
		while (lignes.size() > MAX_LIGNES) lignes.shift()?.Destroy();
		task.defer(() => (sortie.CanvasPosition = new Vector2(0, math.max(0, sortie.AbsoluteCanvasSize.Y - sortie.AbsoluteSize.Y))));
	}

	const historique: string[] = [];
	let position = 0;
	const commande = remoteFunction("CommandeAdmin");

	saisie.FocusLost.Connect((entree) => {
		if (!entree) return;
		const texte = saisie.Text.gsub("^%s+", "")[0].gsub("%s+$", "")[0];
		saisie.Text = "";
		task.defer(() => gui.Enabled && saisie.CaptureFocus());
		if (texte === "") return;
		if (historique[historique.size() - 1] !== texte) historique.push(texte);
		position = historique.size();
		ecrire(`> ${texte}`, COULEURS.attenue);
		const [ok, r] = pcall(() => commande.InvokeServer(texte) as Resultat);
		if (!ok) ecrire(`Pas de réponse du serveur : ${r}`, COULEURS.erreur);
		else ecrire(r.message, r.ok ? COULEURS.ok : COULEURS.erreur);
	});

	UserInputService.InputBegan.Connect((entree) => {
		if (entree.KeyCode === Config.ToucheConsole) {
			gui.Enabled = !gui.Enabled;
			if (gui.Enabled) task.defer(() => saisie.CaptureFocus());
			else saisie.ReleaseFocus();
			return;
		}
		// Flèches haut / bas : commandes précédentes.
		if (!gui.Enabled || !saisie.IsFocused() || historique.size() === 0) return;
		if (entree.KeyCode === Enum.KeyCode.Up) position = math.max(0, position - 1);
		else if (entree.KeyCode === Enum.KeyCode.Down) position = math.min(historique.size(), position + 1);
		else return;
		saisie.Text = historique[position] ?? "";
		saisie.CursorPosition = saisie.Text.size() + 1;
	});

	ecrire("Bienvenue ! Tape « aide » pour voir les commandes.", COULEURS.attenue);
	gui.Parent = joueur.WaitForChild("PlayerGui");
}

export namespace ConsoleAdmin {
	/** Crée la console si le joueur est admin (le serveur décide ; il revérifie chaque commande). */
	export function demarrer(): void {
		task.spawn(() => {
			const [ok, admin] = pcall(() => remoteFunction("EstAdmin").InvokeServer() as boolean);
			if (ok && admin === true) construire();
		});
	}
}
