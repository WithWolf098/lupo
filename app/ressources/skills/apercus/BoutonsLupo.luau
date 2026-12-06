--!strict
-- BoutonsLupo (version Luau, pour les projets sans tsconfig.json) : même comportement que BoutonsLupo.ts,
-- d'après les attributs Lupo* des boutons (LupoSon, LupoVolume, LupoAnim, LupoAnimDuree, LupoAnimForce,
-- LupoSurvol, LupoOuvre, LupoFerme, LupoEtat). Les formules sont celles de l'aperçu de Lupo. Côté CLIENT seulement.
-- États dessinés (éditeur d'images de Lupo) : les enfants du bouton qui ont l'attribut LupoEtatVisuel (survol, appuye,
-- desactive, selectionne) sont cachés ; le bon est montré À LA PLACE du reste du bouton. Ordre : désactivé > appuyé >
-- survol > sélectionné ; un état sans calque passe au suivant. Désactiver : bouton:SetAttribute("LupoEtat", "desactive")
-- (ou bouton.Interactable = false, qui bloque aussi les clics du jeu) ; sélectionner : SetAttribute("LupoEtat", "selectionne").
--
-- Utilisation (LocalScript) :
--   local BoutonsLupo = require(ReplicatedStorage.BoutonsLupo)
--   BoutonsLupo.brancher(ecran, function(nom) Sons.jouer(nom) end) -- 2e argument facultatif (sons par nom)
-- La vraie action d'un bouton (acheter…) se branche à part, sur son Activated.

local RunService = game:GetService("RunService")
local SoundService = game:GetService("SoundService")
local UserInputService = game:GetService("UserInputService")

local BoutonsLupo = {}

local DUREES: { [string]: number } = { enfonce = 0.15, rebond = 0.45, grossit = 0.2, tremble = 0.3 }
local DUREE_SURVOL = 0.12

local function nombre(o: Instance, nom: string, defaut: number, min: number, max: number): number
	local v = o:GetAttribute(nom)
	if typeof(v) == "number" then
		return math.clamp(v, min, max)
	end
	return defaut
end

local function texte(o: Instance, nom: string): string?
	local v = o:GetAttribute(nom)
	if typeof(v) == "string" and v ~= "" then
		return v
	end
	return nil
end

local function sortieDouce(x: number): number
	return 1 - (1 - x) * (1 - x)
end

-- Échelle et décalage d'une animation de clic au temps t (secondes) ; nil = finie.
local function effetClic(anim: string, t: number, duree: number, f: number): (number?, number)
	if t >= duree then
		return nil, 0
	end
	local x = math.max(0, t / duree)
	if anim == "enfonce" then
		local e = if x < 0.35 then sortieDouce(x / 0.35) else 1 - sortieDouce((x - 0.35) / 0.65)
		return 1 - 0.08 * f * e, 0
	elseif anim == "rebond" then
		return 1 - 0.12 * f * math.cos(x * math.pi * 3) * (1 - x), 0
	elseif anim == "grossit" then
		return 1 + 0.12 * f * math.sin(x * math.pi), 0
	elseif anim == "tremble" then
		return 1, 6 * f * math.sin(x * math.pi * 8) * (1 - x)
	end
	return nil, 0
end

local function montrer(o: Instance, visible: boolean)
	if o:IsA("GuiObject") then
		o.Visible = visible
	elseif o:IsA("LayerCollector") then
		o.Enabled = visible
	end
end

-- Cadre visé par LupoOuvre / LupoFerme.
local function trouver(racine: Instance, cible: string, bouton: Instance): Instance?
	if string.lower(cible) == "parent" then
		-- « parent » = la fenêtre du bouton : son ancêtre posé directement dans l'écran (pas le bandeau du titre).
		local x = bouton.Parent
		while x do
			if x:IsA("LayerCollector") then
				return x
			end
			local dessus = x.Parent
			if x:IsA("GuiObject") and (not dessus or dessus:IsA("LayerCollector") or dessus:IsA("Folder")) then
				return x
			end
			x = x.Parent
		end
		return nil
	end
	local morceaux = {}
	for m in string.gmatch(cible, "[^/%.]+") do
		table.insert(morceaux, m)
	end
	local dernier = morceaux[#morceaux]
	local premier: Instance? = nil
	for _, o in racine:GetDescendants() do
		if o.Name == dernier and o ~= bouton then
			premier = premier or o
			local x: Instance? = o
			local ok = true
			for i = #morceaux, 1, -1 do
				if not x or x.Name ~= morceaux[i] then
					ok = false
					break
				end
				x = x.Parent
			end
			if ok then
				return o
			end
		end
	end
	return premier
end

local sons: { [string]: Sound } = {}
local function jouerId(id: string, volume: number)
	local s = sons[id]
	if not s then
		s = Instance.new("Sound")
		s.SoundId = "rbxassetid://" .. id
		s.Parent = SoundService
		sons[id] = s
	end
	s.Volume = volume
	SoundService:PlayLocalSound(s)
end

-- États dessinés : montre le bon calque d'état à la place du reste du bouton. Renvoie la fonction « désactivé ? ».
local function brancherEtats(bouton: GuiButton): () -> boolean
	local function desactive(): boolean
		return not bouton.Interactable or string.lower(texte(bouton, "LupoEtat") or "") == "desactive"
	end
	local etats: { [string]: GuiObject } = {}
	local nombreEtats = 0
	for _, c in bouton:GetChildren() do
		local v = c:GetAttribute("LupoEtatVisuel")
		if c:IsA("GuiObject") and typeof(v) == "string" and not etats[string.lower(v)] then
			etats[string.lower(v)] = c
			nombreEtats += 1
		end
	end
	if nombreEtats == 0 then
		return desactive
	end
	local survole, appuye = false, false
	local montre: GuiObject? = nil
	local caches: { GuiObject } = {}

	local function maj()
		local ordre: { string } = {}
		if desactive() then
			table.insert(ordre, "desactive")
		else
			if appuye then
				table.insert(ordre, "appuye")
				table.insert(ordre, "survol")
			elseif survole then
				table.insert(ordre, "survol")
			end
			if string.lower(texte(bouton, "LupoEtat") or "") == "selectionne" then
				table.insert(ordre, "selectionne")
			end
		end
		local cible: GuiObject? = nil
		for _, e in ordre do
			cible = etats[e]
			if cible then
				break
			end
		end
		if cible == montre then
			return
		end
		if montre then
			montre.Visible = false
		end
		for _, c in caches do
			c.Visible = true
		end
		caches = {}
		montre = cible
		if cible then
			for _, c in bouton:GetChildren() do
				if c:IsA("GuiObject") and c.Visible and typeof(c:GetAttribute("LupoEtatVisuel")) ~= "string" then
					c.Visible = false
					table.insert(caches, c)
				end
			end
			cible.Visible = true
		end
	end

	bouton.MouseEnter:Connect(function()
		survole = true
		maj()
	end)
	bouton.MouseLeave:Connect(function()
		survole, appuye = false, false
		maj()
	end)
	bouton.MouseButton1Down:Connect(function()
		appuye = true
		maj()
	end)
	UserInputService.InputEnded:Connect(function(i: InputObject)
		if appuye and (i.UserInputType == Enum.UserInputType.MouseButton1 or i.UserInputType == Enum.UserInputType.Touch) then
			appuye = false
			-- Au doigt, pas de « quitter » : le survol s'arrête avec l'appui.
			if i.UserInputType == Enum.UserInputType.Touch then
				survole = false
			end
			maj()
		end
	end)
	bouton:GetAttributeChangedSignal("LupoEtat"):Connect(maj)
	bouton:GetPropertyChangedSignal("Interactable"):Connect(maj)
	maj()
	return desactive
end

local function brancherBouton(bouton: GuiButton, racine: Instance, jouerAction: ((string) -> ())?)
	local desactive = brancherEtats(bouton)
	local echelle = bouton:FindFirstChildOfClass("UIScale")
	local echelleBase = if echelle then echelle.Scale else 1
	local positionBase = bouton.Position
	local couleurBase = bouton.BackgroundColor3
	local debutClic: number? = nil
	local survol = { debut = 0, entre = false, depart = 0 }
	local boucle: RBXScriptConnection? = nil

	local function avancementSurvol(maintenant: number): number
		local p = math.min(1, (maintenant - survol.debut) / DUREE_SURVOL)
		return if survol.entre then survol.depart + (1 - survol.depart) * p else survol.depart * (1 - p)
	end

	local function image()
		local maintenant = os.clock()
		local force = nombre(bouton, "LupoAnimForce", 1, 0, 3)
		local anim = string.lower(texte(bouton, "LupoAnim") or "")
		local duree = nombre(bouton, "LupoAnimDuree", DUREES[anim] or 0.2, 0.05, 3)
		local typeSurvol = string.lower(texte(bouton, "LupoSurvol") or "")
		local s, dx, eclat, actif = 1, 0, 0, false
		local p = avancementSurvol(maintenant)
		if typeSurvol == "grossit" then
			s *= 1 + 0.05 * force * p
		elseif typeSurvol == "eclaircit" then
			eclat = 0.18 * force * p
		end
		if maintenant - survol.debut < DUREE_SURVOL then
			actif = true
		end
		if debutClic then
			local e, d = effetClic(anim, maintenant - debutClic, duree, force)
			if e then
				s *= e
				dx = d
				actif = true
			else
				debutClic = nil
			end
		end
		if s ~= 1 and not echelle then
			local nouvelle = Instance.new("UIScale")
			nouvelle.Parent = bouton
			echelle = nouvelle
		end
		if echelle then
			echelle.Scale = echelleBase * s
		end
		-- Position et couleur touchées seulement par les animations qui en ont besoin (le jeu peut les changer).
		if anim == "tremble" then
			bouton.Position = positionBase + UDim2.fromOffset(dx, 0)
		end
		if typeSurvol == "eclaircit" then
			bouton.BackgroundColor3 = couleurBase:Lerp(Color3.new(1, 1, 1), math.min(1, eclat))
		end
		if not actif and boucle then
			boucle:Disconnect()
			boucle = nil
		end
	end

	local function animer()
		if not boucle then
			boucle = RunService.RenderStepped:Connect(image)
		end
	end

	local function changerSurvol(entre: boolean)
		local maintenant = os.clock()
		if entre and avancementSurvol(maintenant) == 0 then
			couleurBase = bouton.BackgroundColor3
		end
		survol = { debut = maintenant, entre = entre, depart = avancementSurvol(maintenant) }
		animer()
	end

	bouton.MouseEnter:Connect(function()
		if not desactive() then
			changerSurvol(true)
		end
	end)
	bouton.MouseLeave:Connect(function()
		changerSurvol(false)
	end)
	bouton.Activated:Connect(function()
		if desactive() then
			return -- désactivé : ni animation, ni son, ni menu
		end
		if debutClic == nil then
			positionBase = bouton.Position
		end
		debutClic = os.clock()
		animer()
		local son = texte(bouton, "LupoSon")
		if son then
			local id = string.match(son, "^rbxassetid://(%d+)$") or string.match(son, "^(%d+)$")
			if id then
				jouerId(id, nombre(bouton, "LupoVolume", 0.5, 0, 10))
			elseif jouerAction then
				jouerAction(son)
			end
		end
		local ferme = texte(bouton, "LupoFerme")
		local ouvre = texte(bouton, "LupoOuvre")
		if ferme then
			local c = trouver(racine, ferme, bouton)
			if c then
				montrer(c, false)
			else
				warn(`BoutonsLupo : « {bouton.Name} » ne trouve pas « {ferme} »`)
			end
		end
		if ouvre then
			local c = trouver(racine, ouvre, bouton)
			if c then
				montrer(c, true)
			else
				warn(`BoutonsLupo : « {bouton.Name} » ne trouve pas « {ouvre} »`)
			end
		end
	end)
end

-- Branche tous les boutons de l'écran (ScreenGui déjà dans PlayerGui). `jouerAction` joue un son de listeSons.json par son nom.
function BoutonsLupo.brancher(racine: Instance, jouerAction: ((string) -> ())?)
	local liste = racine:GetDescendants()
	table.insert(liste, racine)
	for _, o in liste do
		if o:IsA("GuiButton") then
			brancherBouton(o, racine, jouerAction)
		end
	end
end

return BoutonsLupo
