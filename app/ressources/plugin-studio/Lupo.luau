--!strict
-- Plugin Lupo : relie Roblox Studio au logiciel Lupo, sur ce PC uniquement (localhost).
-- Pas « 127.0.0.1 » : depuis décembre 2026, Studio refuse les adresses IP écrites en chiffres
-- (« Request to private/reserved IP addresses is not allowed »), mais accepte « localhost ».
-- Installé et mis à jour automatiquement par Lupo à chaque lancement : ne pas le modifier ici,
-- il serait remplacé. La source est dans app/ressources/plugin-studio/Lupo.luau.
--
-- Fonctionnement : une demande « longue » est toujours ouverte vers Lupo (il répond au bout de
-- quelques secondes, ou tout de suite s'il a quelque chose à dire). Tant qu'elle existe, Lupo
-- sait que ce Studio est ouvert. Si Lupo est fermé, on réessaie toutes les 3 secondes.

local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local LogService = game:GetService("LogService")

local VERSION = "{{VERSION}}"
local ADRESSE = "http://localhost:{{PORT}}/lupo/attendre"
local ADRESSE_RESULTAT = "http://localhost:{{PORT}}/lupo/resultat"

---------------------------------------------------------------------------
-- Sécurité : jeton secret propre à ce PC (écrit par Lupo dans ce fichier à l'installation).
-- Il ne passe JAMAIS sur la connexion : chacun prouve qu'il le connaît avec un HMAC-SHA256.
--  - Lupo → plugin : chaque réponse porte X-Lupo-Preuve = HMAC(jeton, "L|" .. NONCE), NONCE
--    étant tiré au hasard par ce plugin. Sans cette preuve, on n'exécute rien (un autre
--    programme qui aurait pris le port de Lupo ne peut pas la fabriquer).
--  - plugin → Lupo : chaque demande porte HMAC(jeton, "P|" .. défi), le défi étant tiré au
--    hasard par Lupo à son lancement (donné dans une réponse 401, après sa propre preuve).
---------------------------------------------------------------------------
local JETON = "{{JETON}}"

local K256 = {
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
}
local M32 = 4294967296

-- SHA-256 (empreinte brute de 32 octets).
local function sha256(message: string): string
	local longueur = #message
	message ..= "\128" .. string.rep("\0", (55 - longueur) % 64) .. string.pack(">I4I4", math.floor(longueur / 0x20000000), (longueur * 8) % M32)
	local h = { 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19 }
	local w = table.create(64, 0)
	for bloc = 1, #message, 64 do
		for t = 1, 16 do
			w[t] = string.unpack(">I4", message, bloc + (t - 1) * 4)
		end
		for t = 17, 64 do
			local x, y = w[t - 15], w[t - 2]
			local s0 = bit32.bxor(bit32.rrotate(x, 7), bit32.rrotate(x, 18), bit32.rshift(x, 3))
			local s1 = bit32.bxor(bit32.rrotate(y, 17), bit32.rrotate(y, 19), bit32.rshift(y, 10))
			w[t] = (w[t - 16] + s0 + w[t - 7] + s1) % M32
		end
		local a, b, c, d, e, f, g, hh = h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]
		for t = 1, 64 do
			local S1 = bit32.bxor(bit32.rrotate(e, 6), bit32.rrotate(e, 11), bit32.rrotate(e, 25))
			local ch = bit32.bxor(bit32.band(e, f), bit32.band(bit32.bnot(e), g))
			local t1 = (hh + S1 + ch + K256[t] + w[t]) % M32
			local S0 = bit32.bxor(bit32.rrotate(a, 2), bit32.rrotate(a, 13), bit32.rrotate(a, 22))
			local maj = bit32.bxor(bit32.band(a, b), bit32.band(a, c), bit32.band(b, c))
			hh, g, f, e, d, c, b, a = g, f, e, (d + t1) % M32, c, b, a, (t1 + S0 + maj) % M32
		end
		h[1], h[2], h[3], h[4] = (h[1] + a) % M32, (h[2] + b) % M32, (h[3] + c) % M32, (h[4] + d) % M32
		h[5], h[6], h[7], h[8] = (h[5] + e) % M32, (h[6] + f) % M32, (h[7] + g) % M32, (h[8] + hh) % M32
	end
	return string.pack(">I4I4I4I4I4I4I4I4", h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8])
end

-- HMAC-SHA256 en hexadécimal (même calcul que crypto.createHmac('sha256', jeton) côté Lupo).
local function hmac(cle: string, message: string): string
	if #cle > 64 then
		cle = sha256(cle)
	end
	cle ..= string.rep("\0", 64 - #cle)
	local function masque(octet: number): string
		return (string.gsub(cle, ".", function(c: string): string
			return string.char(bit32.bxor(string.byte(c), octet))
		end))
	end
	local brut = sha256(masque(0x5c) .. sha256(masque(0x36) .. message))
	return (string.gsub(brut, ".", function(c: string): string
		return string.format("%02x", string.byte(c))
	end))
end

local NONCE = HttpService:GenerateGUID(false)
local PREUVE_LUPO = hmac(JETON, "L|" .. NONCE)
local preuvePlugin = ""
local refusStudio = "" -- dernier refus de Studio (problème "refus"), affiché dans le panneau

--[[
	Demande à Lupo, avec les preuves. Renvoie (réponse décodée ou nil, problème) :
	problème = nil (tout va bien), "absent" (personne sur le port), "inconnu" (quelqu'un répond
	sans la preuve de Lupo : rien n'est exécuté), "erreur" (Lupo a répondu une erreur),
	"refus" (Studio a refusé d'envoyer la requête : message dans `refusStudio`).
]]
local function appeler(adresse: string, texteCorps: string): (any, string?)
	for _ = 1, 2 do
		local ok, reponse = pcall(function()
			return HttpService:RequestAsync({
				Url = adresse,
				Method = "POST",
				Headers = {
					["Content-Type"] = "application/json",
					["X-Lupo"] = "1",
					["X-Lupo-Nonce"] = NONCE,
					["X-Lupo-Preuve"] = preuvePlugin,
				},
				Body = texteCorps,
			})
		end)
		if not ok then
			-- « HttpError: ConnectFail… » = Lupo fermé. Autre message = Studio refuse la requête
			-- (permission, réglage de Roblox) : on l'affiche au lieu de dire « Lupo n'est pas ouvert ».
			local message = tostring(reponse)
			if string.find(message, "HttpError", 1, true) then
				return nil, "absent"
			end
			refusStudio = message
			return nil, "refus"
		end
		local preuve = nil
		for nom, valeur in reponse.Headers do
			if string.lower(nom) == "x-lupo-preuve" then
				preuve = valeur
			end
		end
		if preuve ~= PREUVE_LUPO then
			return nil, "inconnu"
		end
		local okJ, d = pcall(function()
			return HttpService:JSONDecode(reponse.Body)
		end)
		local donnees = if okJ and type(d) == "table" then d else nil
		if reponse.StatusCode == 401 and donnees and type(donnees.defi) == "string" then
			-- C'est bien Lupo (preuve vérifiée) : on répond à son défi, puis on réessaie.
			preuvePlugin = hmac(JETON, "P|" .. donnees.defi)
		elseif reponse.Success then
			return donnees, nil
		else
			return donnees, "erreur"
		end
	end
	return nil, "erreur"
end

local function poster(adresse: string, corps: any): boolean
	local okJ, texteCorps = pcall(function()
		return HttpService:JSONEncode(corps)
	end)
	if not okJ then
		return false
	end
	local _, probleme = appeler(adresse, texteCorps)
	return probleme == nil
end

local function niveauLog(t: Enum.MessageType): string
	if t == Enum.MessageType.MessageError then
		return "erreur"
	elseif t == Enum.MessageType.MessageWarning then
		return "avert"
	elseif t == Enum.MessageType.MessageInfo then
		return "info"
	end
	return "sortie"
end

-- Texte lisible d'une valeur Luau (résultats du code de l'agent, print).
local function decrireValeur(v: any, profondeur: number): string
	local t = typeof(v)
	if t == "Instance" then
		return v:GetFullName() .. " [" .. v.ClassName .. "]"
	elseif t == "string" then
		return if profondeur == 0 then v else string.format("%q", string.sub(v, 1, 200))
	elseif t == "table" then
		if profondeur > 2 then
			return "{…}"
		end
		local parties, n = {}, 0
		for k, x in v do
			n += 1
			if n > 30 then
				table.insert(parties, "…")
				break
			end
			local cle = if type(k) == "number" then "" else tostring(k) .. " = "
			table.insert(parties, cle .. decrireValeur(x, profondeur + 1))
		end
		return "{" .. table.concat(parties, ", ") .. "}"
	elseif t == "nil" or t == "boolean" or t == "number" then
		return tostring(v)
	end
	return t .. "(" .. tostring(v) .. ")"
end

-- Message d'erreur + pile d'appels, sans les lignes du plugin lui-même (inutiles pour l'agent).
local function pileSansPlugin(e: any): string
	local lignes = {}
	for _, l in string.split(debug.traceback(tostring(e), 2), "\n") do
		if l ~= "" and not string.find(l, "Lupo.rbxmx", 1, true) then
			table.insert(lignes, l)
		end
	end
	return table.concat(lignes, "\n")
end

-- `require` pour le code d'un agent. En mode édition, Studio garde le résultat du 1er require d'un
-- module pour toute la session du plugin, même après une synchro qui change son code : l'agent
-- testerait l'ancienne version. Ici, chaque exécution relit les modules du jeu depuis leur Source
-- (une seule fois par exécution, comme un vrai require ; leurs require à eux passent aussi par ici).
-- `base` = les globales du code de l'agent (print/warn vers sa sortie, `game` suivi d'une rafale…).
local function requireFrais(base: { [string]: any }): (any) -> any
	local charges: { [Instance]: { any } } = {}
	local enCours: { [Instance]: boolean } = {}
	-- `_G` des modules propre à l'exécution : le RuntimeLib de roblox-ts y note chaque module importé
	-- (`_G[module] = TS`) et refuse un 2e RuntimeLib (« multiple TS runtimes ») si la marque d'une
	-- exécution précédente y est encore. Lecture des autres valeurs : le vrai `_G`.
	local gExecution = setmetatable({}, { __index = _G })
	local function req(m: any): any
		if typeof(m) ~= "Instance" or not m:IsA("ModuleScript") then
			return require(m) -- id d'un asset, ou erreur normale de require
		end
		local deja = charges[m]
		if deja then
			return deja[1]
		end
		local nom = m:GetFullName()
		if enCours[m] then
			error("module requis en boucle (require circulaire) : " .. nom, 2)
		end
		local fn, err = loadstring(m.Source, "=" .. nom)
		if not fn then
			error("erreur de syntaxe dans " .. nom .. " : " .. tostring(err), 2)
		end
		setfenv(fn, setmetatable({ script = m, require = req, _G = gExecution }, { __index = base }))
		enCours[m] = true
		local r = table.pack(pcall(fn))
		enCours[m] = nil
		if not r[1] then
			error(r[2], 0)
		end
		if r.n ~= 2 then
			error("le module " .. nom .. " doit renvoyer exactement une valeur", 2)
		end
		charges[m] = { r[2] }
		return r[2]
	end
	return req
end

-- Compile le code d'un agent : ses print/warn vont dans `sortie` (300 lignes max), `env` remplace
-- des globales (ex. `game`). Renvoie la fonction, ou le message d'erreur de syntaxe.
local function compilerCode(code: string, sortie: { string }, env: { [string]: any }?): (((...any) -> ...any)?, string?)
	local fn, errSyntaxe = loadstring(code, "=code")
	if not fn then
		return nil, "Erreur de syntaxe : " .. tostring(errSyntaxe)
	end
	local function ecrire(prefixe: string, ...: any)
		local valeurs = table.pack(...)
		local morceaux = {}
		for i = 1, valeurs.n do
			morceaux[i] = decrireValeur(valeurs[i], 0)
		end
		if #sortie < 300 then
			table.insert(sortie, prefixe .. string.sub(table.concat(morceaux, " "), 1, 2000))
		end
	end
	local globales: { [string]: any } = {
		print = function(...)
			ecrire("", ...)
		end,
		warn = function(...)
			ecrire("⚠ ", ...)
		end,
	}
	for k, v in env or {} do
		globales[k] = v
	end
	globales.require = requireFrais(globales)
	setfenv(fn, setmetatable(globales, { __index = getfenv(1) }))
	return fn, nil
end

-- Heure (secondes Unix, au millième) : la même horloge dans la place d'édition et dans les copies
-- serveur / client d'une partie (même PC), comme l'heure des lignes de LogService:GetLogHistory().
local function maintenant(): number
	return DateTime.now().UnixTimestampMillis / 1000
end

---------------------------------------------------------------------------
-- Sortie de Studio (outil studio_logs). Chaque copie (édition, serveur, client d'une partie) a sa
-- propre sortie : en partie, la copie serveur lit la sienne et demande celle du client.
---------------------------------------------------------------------------
local function logs(commande: any): any
	local niveau = commande.niveau or "tout"
	local filtre = if type(commande.filtre) == "string" and commande.filtre ~= "" then string.lower(commande.filtre) else nil
	local nombreMax = math.clamp(tonumber(commande.nombre) or 60, 1, 400)
	local choisies = {}
	local histo = LogService:GetLogHistory()
	for i = #histo, 1, -1 do
		local e = histo[i]
		local n = niveauLog(e.messageType)
		local garde = niveau == "tout"
			or (niveau == "erreurs" and n == "erreur")
			or (niveau == "avertissements" and (n == "erreur" or n == "avert"))
		if garde and filtre and not string.find(string.lower(e.message), filtre, 1, true) then
			garde = false
		end
		if garde then
			table.insert(choisies, 1, { t = e.timestamp, n = n, m = string.sub(e.message, 1, 2000) })
			if #choisies >= nombreMax then
				break
			end
		end
	end
	return { id = commande.id, ok = true, lignes = choisies, total = #histo }
end

---------------------------------------------------------------------------
-- Captures pour les agents. Un plugin ne peut pas photographier l'écran : c'est Lupo qui photographie
-- la fenêtre de Studio. Le plugin cadre la caméra sur une cible, cache la sélection, et pose 4 petits
-- carrés magenta aux coins de la vue 3D pour que Lupo sache où la découper.
-- Étapes : debut (sauve la vue, cadre, marque) → sans_marque → [vue …] → fin (remet tout).
-- Pendant une partie (Play), ces étapes arrivent à la copie serveur du plugin, qui les relaie à la
-- copie client (caméra du joueur) : voir lienPartie plus bas.
---------------------------------------------------------------------------
local CoreGui = game:GetService("CoreGui")
local Selection = game:GetService("Selection")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

local marque: ScreenGui? = nil
type VueSauvee = { cframe: CFrame, focus: CFrame, type: Enum.CameraType, selection: { Instance } }
local vueSauvee: VueSauvee? = nil

local function retirerMarque()
	if marque then
		marque:Destroy()
		marque = nil
	end
end

local function poserMarque()
	retirerMarque()
	local g = Instance.new("ScreenGui")
	g.Name = "LupoMarque"
	g.IgnoreGuiInset = true
	g.DisplayOrder = 2147483647
	g.ResetOnSpawn = false
	for _, coin in { Vector2.new(0, 0), Vector2.new(1, 0), Vector2.new(0, 1), Vector2.new(1, 1) } do
		local f = Instance.new("Frame")
		f.AnchorPoint = coin
		f.Position = UDim2.fromScale(coin.X, coin.Y)
		f.Size = UDim2.fromOffset(10, 10)
		f.BackgroundColor3 = Color3.fromRGB(255, 0, 255)
		f.BorderSizePixel = 0
		f.Parent = g
	end
	g.Parent = CoreGui
	marque = g
	-- Sécurité : si Lupo ne revient pas (fermé en pleine capture), la marque part toute seule.
	task.delay(15, function()
		if marque == g then
			retirerMarque()
		end
	end)
end

-- Laisse Studio dessiner quelques images avant que Lupo photographie.
local function laisserDessiner()
	task.wait(0.15)
end

-- Objet au bout d'un chemin « Workspace.Carte.Tour » (le service peut être omis : Workspace par défaut).
local function chercherCible(chemin: string): (Instance?, string?)
	local morceaux = string.split(chemin, ".")
	local depart: Instance? = nil
	local ok, s = pcall(function()
		return game:FindService(morceaux[1])
	end)
	if ok and s then
		depart = s
		table.remove(morceaux, 1)
	elseif string.lower(morceaux[1]) == "game" then
		depart = game
		table.remove(morceaux, 1)
	else
		depart = workspace
	end
	local inst = depart
	for _, nom in morceaux do
		local suivant = inst and inst:FindFirstChild(nom)
		if not suivant then
			local noms = {}
			for _, e in (inst :: Instance):GetChildren() do
				if #noms < 15 then
					table.insert(noms, e.Name)
				end
			end
			return nil, "« " .. nom .. " » introuvable dans " .. (inst :: Instance):GetFullName() .. ". Enfants : " .. table.concat(noms, ", ")
		end
		inst = suivant
	end
	return inst, nil
end

local COINS = {
	Vector3.new(-1, -1, -1), Vector3.new(1, -1, -1), Vector3.new(-1, 1, -1), Vector3.new(1, 1, -1),
	Vector3.new(-1, -1, 1), Vector3.new(1, -1, 1), Vector3.new(-1, 1, 1), Vector3.new(1, 1, 1),
}
local MAX_PIECES = 3000 -- au-delà, on cadre la boîte qui les contient toutes (plus rapide)

-- Demi-taille, dans les axes du monde, de la boîte d'une pièce.
local function etendue(cf: CFrame, taille: Vector3): Vector3
	local demi = taille / 2
	local r, h, a = cf.RightVector, cf.UpVector, cf.LookVector
	return Vector3.new(
		math.abs(r.X) * demi.X + math.abs(h.X) * demi.Y + math.abs(a.X) * demi.Z,
		math.abs(r.Y) * demi.X + math.abs(h.Y) * demi.Y + math.abs(a.Y) * demi.Z,
		math.abs(r.Z) * demi.X + math.abs(h.Z) * demi.Y + math.abs(a.Z) * demi.Z
	)
end

local function ajouterCoins(points: { Vector3 }, cf: CFrame, taille: Vector3)
	local demi = taille / 2
	for _, c in COINS do
		table.insert(points, cf:PointToWorldSpace(demi * c))
	end
end

local function piecesVisibles(inst: Instance): { BasePart }
	local camera = workspace.CurrentCamera
	local liste = {}
	for _, d in inst:GetDescendants() do
		if d:IsA("BasePart") and not d:IsA("Terrain") and d.Transparency < 1 and not (camera and d:IsDescendantOf(camera)) then
			table.insert(liste, d)
		end
	end
	return liste
end

-- Un grand sol plat bien plus large que tout le reste (ex. la Baseplate) : on cadre le reste (le sol
-- reste visible dessous). Sans ça, une capture de Workspace montre surtout du ciel.
local function sansGrandsSols(pieces: { BasePart }): { BasePart }
	local sols, autres = {}, {}
	for _, p in pieces do
		local e = etendue(p.CFrame, p.Size)
		local petit = math.min(e.X, e.Z)
		if petit >= 32 and e.Y <= petit / 10 then
			table.insert(sols, p)
		else
			table.insert(autres, p)
		end
	end
	if #sols == 0 or #autres == 0 then
		return pieces
	end
	local mini, maxi = Vector3.one * math.huge, -Vector3.one * math.huge
	for _, p in autres do
		local e = etendue(p.CFrame, p.Size)
		mini = mini:Min(p.Position - e)
		maxi = maxi:Max(p.Position + e)
	end
	local largeur = math.max(maxi.X - mini.X, maxi.Z - mini.Z, 4)
	for _, p in sols do
		local e = etendue(p.CFrame, p.Size)
		if 2 * math.min(e.X, e.Z) <= 3 * largeur then
			table.insert(autres, p) -- sol à l'échelle du reste (ex. une arène) : gardé
		end
	end
	return autres
end

local function pointsDe(pieces: { BasePart }): { Vector3 }
	local points = {}
	if #pieces <= MAX_PIECES then
		for _, p in pieces do
			ajouterCoins(points, p.CFrame, p.Size)
		end
		return points
	end
	local mini, maxi = Vector3.one * math.huge, -Vector3.one * math.huge
	for _, p in pieces do
		local e = etendue(p.CFrame, p.Size)
		mini = mini:Min(p.Position - e)
		maxi = maxi:Max(p.Position + e)
	end
	ajouterCoins(points, CFrame.new((mini + maxi) / 2), maxi - mini)
	return points
end

-- Repère de l'objet (son orientation, pour les vues ; centré sur ce qui est visible) et les points
-- qui doivent tenir dans l'image (coins des pièces visibles).
local function formeDe(inst: Instance): (CFrame?, { Vector3 }?)
	local orientation = CFrame.identity
	local points: { Vector3 } = {}
	if inst:IsA("BasePart") and not inst:IsA("Terrain") then
		orientation = inst.CFrame.Rotation
		ajouterCoins(points, inst.CFrame, inst.Size)
	elseif inst:IsA("Attachment") then
		ajouterCoins(points, CFrame.new(inst.WorldPosition), Vector3.new(4, 4, 4))
	else
		if inst:IsA("Model") then
			orientation = inst:GetPivot().Rotation
		end
		local pieces = sansGrandsSols(piecesVisibles(inst))
		if #pieces > 0 then
			points = pointsDe(pieces)
		elseif inst:IsA("Model") and #inst:GetDescendants() > 0 then
			local cf, taille = inst:GetBoundingBox() -- tout est transparent : sa boîte quand même
			ajouterCoins(points, cf, taille)
		end
	end
	if #points == 0 then
		return nil, nil
	end
	local mini, maxi = Vector3.one * math.huge, -Vector3.one * math.huge
	for _, p in points do
		local l = orientation:PointToObjectSpace(p)
		mini = mini:Min(l)
		maxi = maxi:Max(l)
	end
	return CFrame.new(orientation:PointToWorldSpace((mini + maxi) / 2)) * orientation, points
end

-- Direction de la caméra vue depuis l'objet (dans son repère : l'avant d'un modèle est -Z).
local VUES: { [string]: Vector3 } = {
	face = Vector3.new(0, 0.25, -1),
	dos = Vector3.new(0, 0.25, 1),
	gauche = Vector3.new(-1, 0.25, 0),
	droite = Vector3.new(1, 0.25, 0),
	dessus = Vector3.new(0, 1, 0),
	trois_quarts = Vector3.new(0.75, 0.6, -1),
}
local MARGE = 0.94 -- l'objet occupe 94 % de l'image dans sa plus grande dimension

-- Dernier cadrage (pour vérifier pendant une rafale que la cible reste dans l'image).
local dernierCadrage: { inst: Instance, recule: number, recul: number }? = nil

local function cadrer(cheminCible: string, vue: string?, recul: number?): (string?, string?)
	local inst, err = chercherCible(cheminCible)
	if not inst then
		return nil, err
	end
	local camera = workspace.CurrentCamera
	if not camera then
		return nil, "Pas de caméra dans cette vue."
	end
	local repere, points = formeDe(inst)
	if not repere or not points then
		return nil, inst:GetFullName() .. " n'a rien de visible à cadrer."
	end
	local nomVue = if vue and VUES[vue] then vue else "trois_quarts"
	local avant = -repere:VectorToWorldSpace(VUES[nomVue].Unit)
	local haut = if nomVue == "dessus" then repere.LookVector else repere.UpVector
	local droite = avant:Cross(haut)
	if droite.Magnitude < 1e-4 then
		droite = avant:Cross(Vector3.zAxis)
	end
	droite = droite.Unit
	local dessus = droite:Cross(avant).Unit

	-- Cadrage serré et centré, calculé exactement : pour chaque point (x, y sur les côtés, z en
	-- profondeur), la caméra placée en (ox, oy) à la distance d le voit si |x - ox| ≤ tanH·(d + z)
	-- (pareil en hauteur). La plus petite distance qui marche pour tous et le décalage qui centre
	-- en découlent directement.
	local ecran = camera.ViewportSize
	local tanV = math.tan(math.rad(camera.FieldOfView) / 2) * MARGE
	local tanH = tanV * ecran.X / math.max(ecran.Y, 1)
	local centre = repere.Position
	local ax, bx, ay, by = -math.huge, math.huge, -math.huge, math.huge
	local z0, z1 = math.huge, -math.huge
	for _, p in points do
		local v = p - centre
		local x, y, z = v:Dot(droite), v:Dot(dessus), v:Dot(avant)
		ax, bx = math.max(ax, x - tanH * z), math.min(bx, x + tanH * z)
		ay, by = math.max(ay, y - tanV * z), math.min(by, y + tanV * z)
		z0, z1 = math.min(z0, z), math.max(z1, z)
	end
	local distance = math.max(
		(ax - bx) / (2 * tanH),
		(ay - by) / (2 * tanV),
		-- Le point le plus proche reste à une bonne distance (sinon un objet profond, vu de dessus
		-- par exemple, est écrasé par la perspective : le haut remplit tout).
		-z0 + math.max(0.4 * (z1 - z0), 0.5)
	)
	local ox, oy = (ax + bx) / 2, (ay + by) / 2
	local recule = distance * math.clamp(recul or 1, 0.05, 50)
	local position = centre + droite * ox + dessus * oy - avant * recule
	camera.CFrame = CFrame.lookAt(position, position + avant, dessus)
	-- Focus droit devant (pas sur le centre de l'objet) : Studio tourne la caméra vers son Focus.
	camera.Focus = CFrame.new(position + avant * recule)
	dernierCadrage = { inst = inst, recule = recule, recul = math.clamp(recul or 1, 0.05, 50) }
	return inst:GetFullName(), nil
end

-- Remet la caméra (et la sélection) comme avant la capture. En partie, toujours : la caméra du
-- joueur ne peut pas rester figée.
local function rendreVue(garder: boolean)
	retirerMarque()
	local v = vueSauvee
	if not v then
		return
	end
	vueSauvee = nil
	local camera = workspace.CurrentCamera
	if camera and (not garder or not RunService:IsEdit()) then
		camera.CameraType = v.type
		camera.CFrame = v.cframe
		camera.Focus = v.focus
	end
	pcall(function()
		Selection:Set(v.selection)
	end)
end

---------------------------------------------------------------------------
-- Rafale avec code (option « code » de studio_rafale, mode édition seulement) : le code de l'agent
-- lance une action (animation, tween, effet) au moment où Lupo commence à photographier. Tout se
-- passe dans un enregistrement ChangeHistoryService ANNULÉ à la fin : la place revient comme avant.
-- En mode édition, les AnimationTrack n'avancent pas seules (vérifié le 2026-11-16) : le plugin les
-- fait avancer avec Animator:StepAnimations à chaque Heartbeat. Les Tweens créés par le code
-- (game:GetService("TweenService") est suivi) sont arrêtés avant l'annulation.
---------------------------------------------------------------------------
local rafaleCode: any = nil
local arreterRafale: (raison: string?) -> any

-- `game` vu par le code de la rafale : identique, sauf TweenService:Create qui note les Tweens créés.
local function gameSuivi(tweens: { Tween }): any
	local TweenService = game:GetService("TweenService")
	local function relais(objet: any)
		return function(_, k)
			local v = objet[k]
			if type(v) == "function" then
				return function(_, ...)
					return v(objet, ...)
				end
			end
			return v
		end
	end
	local ts = setmetatable({
		Create = function(_, ...)
			local t = TweenService:Create(...)
			table.insert(tweens, t)
			return t
		end,
	}, { __index = relais(TweenService) })
	return setmetatable({
		GetService = function(_, nom)
			return if nom == "TweenService" then ts else game:GetService(nom)
		end,
		FindService = function(_, nom)
			return if nom == "TweenService" then ts else game:FindService(nom)
		end,
	}, { __index = relais(game) })
end

-- Recul en plus (studs) pour que tous les points tiennent dans l'image, caméra actuelle ; `marge`
-- = la même marge que le cadrage. 0 = tout est visible.
local function reculManquant(points: { Vector3 }, marge: number): number
	local camera = workspace.CurrentCamera
	if not camera then
		return 0
	end
	local ecran = camera.ViewportSize
	local tanV = math.tan(math.rad(camera.FieldOfView) / 2) * marge
	local tanH = tanV * ecran.X / math.max(ecran.Y, 1)
	local cf = camera.CFrame
	local manque = 0
	for _, p in points do
		local l = cf:PointToObjectSpace(p)
		local profondeur = -l.Z
		manque = math.max(manque, math.abs(l.X) / tanH - profondeur, math.abs(l.Y) / tanV - profondeur)
	end
	return manque
end

local function lancerRafale(commande: any): (boolean, string?)
	if not RunService:IsEdit() then
		return false, "Le code d'une rafale ne marche qu'en mode édition (pas pendant une partie)."
	end
	if rafaleCode then
		return false, "Une rafale avec code est déjà en cours."
	end
	local r: any = {
		sortie = {},
		tweens = {},
		connexions = {},
		animateurs = {},
		pistesAvant = {},
		fini = false,
		debut = os.clock(),
		manque = 0,
		sortieA = nil,
	}
	local fn, err = compilerCode(tostring(commande.code or ""), r.sortie, { game = gameSuivi(r.tweens) })
	if not fn then
		return false, err
	end
	local enregistrement = ChangeHistoryService:TryBeginRecording("Lupo : rafale (annulée à la fin)")
	if not enregistrement then
		return false, "Studio est occupé par un autre changement (enregistrement en cours) : réessaie dans un instant."
	end
	r.enregistrement = enregistrement
	rafaleCode = r

	-- Animations : tous les Animator du Workspace (et ceux que le code ajoute) avancent à chaque image.
	local function suivre(a: Instance)
		if a:IsA("Animator") and not r.animateurs[a] then
			r.animateurs[a] = true
			local avant = {}
			for _, piste in (a :: Animator):GetPlayingAnimationTracks() do
				avant[piste] = true
			end
			r.pistesAvant[a] = avant
		end
	end
	for _, d in workspace:GetDescendants() do
		suivre(d)
	end
	table.insert(r.connexions, workspace.DescendantAdded:Connect(suivre))
	table.insert(
		r.connexions,
		RunService.Heartbeat:Connect(function(dt)
			for a in r.animateurs do
				local animateur = a :: Animator
				if not animateur.Parent then
					r.animateurs[a] = nil
				elseif #animateur:GetPlayingAnimationTracks() > 0 then
					pcall(animateur.StepAnimations, animateur, dt)
				end
			end
		end)
	)

	-- La cible doit rester dans l'image : vérifiée 10 fois par seconde.
	local cadrage = if commande.surveiller then dernierCadrage else nil
	if cadrage then
		task.spawn(function()
			while rafaleCode == r do
				if cadrage.inst.Parent then
					local _, points = formeDe(cadrage.inst)
					if points then
						if not r.sortieA and reculManquant(points, 1) > 0.01 then
							r.sortieA = os.clock() - r.debut
						end
						r.manque = math.max(r.manque, reculManquant(points, MARGE))
					end
				end
				task.wait(0.1)
			end
		end)
		r.cadrage = cadrage
	end

	r.fil = task.spawn(function()
		local ok, e = xpcall(fn, pileSansPlugin)
		if not ok then
			r.erreur = tostring(e)
		end
		r.fini = true
	end)
	-- Sécurité : si Lupo ne revient pas, la place est quand même remise.
	task.delay(60, function()
		if rafaleCode == r then
			arreterRafale("Lupo n'a pas terminé la rafale")
		end
	end)
	return true, nil
end

-- Arrête la rafale en cours (s'il y en a une) et remet la place comme avant. `raison` : pourquoi
-- elle est coupée avant la fin prévue (synchro, code de l'agent…).
function arreterRafale(raison: string?): any
	local r = rafaleCode
	if not r then
		return nil
	end
	rafaleCode = nil
	for _, c in r.connexions do
		c:Disconnect()
	end
	local encore = not r.fini
	if encore then
		pcall(task.cancel, r.fil)
	end
	for _, t in r.tweens do
		pcall(function()
			t:Cancel()
		end)
	end
	for a, avant in r.pistesAvant do
		pcall(function()
			local animateur = a :: Animator
			if animateur.Parent then
				for _, piste in animateur:GetPlayingAnimationTracks() do
					if not avant[piste] then
						piste:Stop(0)
					end
				end
				animateur:StepAnimations(0)
			end
		end)
	end
	ChangeHistoryService:FinishRecording(r.enregistrement, Enum.FinishRecordingOperation.Cancel)
	local resultat: any = { sortie = r.sortie, erreur = r.erreur, encore = encore, interrompue = raison }
	if r.sortieA and r.cadrage then
		-- Recul conseillé : celui de la rafale × (distance + recul manquant) / distance, +10 %.
		local c = r.cadrage
		resultat.horsCadre = math.floor(r.sortieA * 10 + 0.5) / 10
		resultat.reculConseille = math.ceil(c.recul * (c.recule + r.manque) / c.recule * 1.1 * 10) / 10
	end
	return resultat
end

local function capture(commande: any): any
	local camera = workspace.CurrentCamera
	local etape = commande.etape
	if not camera then
		return { id = commande.id, ok = false, erreurs = { "Pas de caméra dans cette vue." } }
	end
	if etape == "debut" then
		if not vueSauvee then
			local selection = {}
			pcall(function()
				selection = Selection:Get()
			end)
			local v: VueSauvee = { cframe = camera.CFrame, focus = camera.Focus, type = camera.CameraType, selection = selection }
			vueSauvee = v
			-- Sécurité : si Lupo ne revient pas (fermé en pleine capture), la caméra est rendue.
			task.delay(60, function()
				if vueSauvee == v then
					rendreVue(false)
				end
			end)
		end
		pcall(function()
			Selection:Set({}) -- pas de contours bleus sur la photo
		end)
		local cadre = nil
		if commande.cible then
			if not RunService:IsEdit() then
				camera.CameraType = Enum.CameraType.Scriptable -- sinon la caméra du joueur reprend sa place
			end
			local nom, err = cadrer(commande.cible, commande.vue, commande.recul)
			if not nom then
				rendreVue(false)
				return { id = commande.id, ok = false, erreurs = { err } }
			end
			cadre = nom
		end
		poserMarque()
		laisserDessiner()
		return { id = commande.id, ok = true, cible = cadre, ecran = { camera.ViewportSize.X, camera.ViewportSize.Y } }
	elseif etape == "sans_marque" then
		retirerMarque()
		laisserDessiner()
		return { id = commande.id, ok = true }
	elseif etape == "vue" then
		local nom, err = cadrer(commande.cible, commande.vue, commande.recul)
		laisserDessiner()
		return { id = commande.id, ok = nom ~= nil, erreurs = if err then { err } else nil }
	elseif etape == "lancer" then
		local ok, err = lancerRafale(commande)
		return { id = commande.id, ok = ok, erreurs = if err then { err } else nil }
	elseif etape == "arreter" then
		return { id = commande.id, ok = true, rafale = arreterRafale(nil) }
	elseif etape == "fin" then
		arreterRafale("capture terminée en erreur")
		rendreVue(commande.garder == true)
		return { id = commande.id, ok = true }
	end
	return { id = commande.id, ok = false, erreurs = { "Étape de capture inconnue : " .. tostring(etape) } }
end

---------------------------------------------------------------------------
-- Partie (Play) lancée par l'utilisateur : la copie serveur du plugin se connecte à Lupo comme
-- « partie » de ce Studio (le client ne peut pas : HTTP réservé au serveur) et relaie les captures à
-- la copie client par un RemoteFunction, posé seulement dans la copie de la partie (jamais dans la
-- place). Les deux cadrent leur caméra et posent la marque : Lupo trouve celle de la vue affichée
-- (Client ou Serveur).
---------------------------------------------------------------------------
local NOM_RELAIS_CAPTURE = "LupoCaptureRelais"

local function captureServeur(relais: RemoteFunction, commande: any): any
	local joueur = game:GetService("Players"):GetPlayers()[1]
	local duClient: any = nil
	if joueur then
		local fini = false
		task.spawn(function()
			local ok, r = pcall(function()
				return relais:InvokeClient(joueur, commande)
			end)
			if ok and type(r) == "table" then
				duClient = r
			end
			fini = true
		end)
		local limite = os.clock() + 5
		while not fini and os.clock() < limite do
			task.wait()
		end
	end
	local ici = capture(commande) -- caméra du serveur (vue « Serveur » de Studio, ou partie sans joueur)
	if duClient and duClient.ok then
		duClient.id = commande.id
		duClient.joueur = true
		return duClient
	end
	return ici
end

-- Sortie d'une partie : celle du serveur (ici) + celle du client du premier joueur (par le relais).
local function logsServeur(relais: RemoteFunction, commande: any): any
	local r = logs(commande)
	r.partie = true
	local joueur = game:GetService("Players"):GetPlayers()[1]
	if joueur then
		local fini = false
		task.spawn(function()
			local ok, c = pcall(function()
				return relais:InvokeClient(joueur, { type = "logs", niveau = commande.niveau, nombre = commande.nombre, filtre = commande.filtre })
			end)
			if ok and type(c) == "table" and type(c.lignes) == "table" then
				r.client = c.lignes
				r.totalClient = c.total
			end
			fini = true
		end)
		local limite = os.clock() + 5
		while not fini and os.clock() < limite do
			task.wait()
		end
	end
	return r
end

local function lienPartie()
	local relais = Instance.new("RemoteFunction")
	relais.Name = NOM_RELAIS_CAPTURE
	relais.Archivable = false
	relais.Parent = game:GetService("ReplicatedStorage")
	local id = HttpService:GenerateGUID(false)
	local resultats = {}
	while true do
		local okC, texteCorps = pcall(function()
			return HttpService:JSONEncode({
				session = id,
				partie = true,
				version = VERSION,
				placeId = tostring(game.PlaceId),
				gameId = tostring(game.GameId),
				nom = game.Name,
				resultats = resultats,
			})
		end)
		resultats = {}
		local donnees: any = nil
		if okC then
			local d, probleme = appeler(ADRESSE, texteCorps)
			if not probleme then
				donnees = d
			end
		end
		if not donnees then
			task.wait(3)
		elseif donnees.version ~= VERSION then
			return -- plugin ancien : Lupo ne s'en sert pas
		else
			for _, commande in (donnees.commandes or {}) :: { any } do
				local ok, r = pcall(function()
					if commande.type == "capture" then
						return captureServeur(relais, commande)
					elseif commande.type == "logs" then
						return logsServeur(relais, commande)
					end
					return { id = commande.id, ok = false, erreurs = { "Commande impossible pendant une partie : " .. tostring(commande.type) } }
				end)
				table.insert(resultats, if ok then r else { id = commande.id, ok = false, erreurs = { tostring(r) } })
			end
		end
	end
end

---------------------------------------------------------------------------
-- Playtest lancé par Lupo (outil studio_playtest). Studio relance le plugin dans les copies du jeu :
-- côté serveur, on exécute le test de l'agent (code ou scénario) puis on termine la partie avec le
-- verdict (StudioTestService:EndTest → reçu par ExecutePlayModeAsync côté édition) ; côté client
-- (un par joueur), on renvoie la sortie du client et on joue les actions du scénario.
--
-- Scénarios : les actions d'un vrai joueur sont simulées dans SON client avec
-- UserInputService:CreateVirtualInput (touches, clics, texte tapé ; sur un appareil tactile simulé,
-- les clics deviennent des touchers). Vérifié dans Studio : les clics sont en pixels de l'écran
-- (AbsolutePosition + la barre du haut de Roblox), la touche W fait marcher le personnage, le texte
-- arrive dans la zone qui a le focus et Entrée la valide. Le serveur déroule les étapes et envoie
-- celles d'un joueur à son client par le RemoteFunction LupoScenarioRelais (copie de test seulement).
---------------------------------------------------------------------------
local FIN_TEST = {}
local NOM_RELAIS_SCENARIO = "LupoScenarioRelais"

local function arrondir(x: number, chiffres: number?): number
	local m = 10 ^ (chiffres or 1)
	return math.floor(x * m + 0.5) / m
end

local function joueurLocal(): Player
	return game:GetService("Players").LocalPlayer
end

local function playerGui(): PlayerGui?
	local j = joueurLocal()
	return if j then j:FindFirstChildOfClass("PlayerGui") else nil
end

-- Chemin lisible d'un objet d'interface, depuis PlayerGui (« Boutique.Cadre.Acheter »).
local function cheminGui(o: Instance): string
	local morceaux = {}
	local x: Instance? = o
	while x and not x:IsA("PlayerGui") and x ~= game do
		table.insert(morceaux, 1, x.Name)
		x = x.Parent
	end
	return table.concat(morceaux, ".")
end

-- Objet de l'interface du joueur : chemin depuis PlayerGui (« PlayerGui. » accepté), ou un simple
-- nom cherché partout dans PlayerGui.
local function chercherGui(chemin: string): (Instance?, string?)
	local pg = playerGui()
	if not pg then
		return nil, "PlayerGui introuvable (pas de joueur ?)"
	end
	local morceaux = string.split(chemin, ".")
	if string.lower(morceaux[1]) == "playergui" then
		table.remove(morceaux, 1)
	end
	if #morceaux == 1 then
		local o = pg:FindFirstChild(morceaux[1], true)
		if o then
			return o, nil
		end
	end
	local inst: Instance = pg
	for _, nom in morceaux do
		local suivant = inst:FindFirstChild(nom)
		if not suivant then
			local noms = {}
			for _, e in inst:GetChildren() do
				if #noms < 15 then
					table.insert(noms, e.Name)
				end
			end
			local ou = if inst == pg then "PlayerGui" else cheminGui(inst)
			return nil, "« " .. nom .. " » introuvable dans " .. ou .. " (enfants : " .. (if #noms > 0 then table.concat(noms, ", ") else "aucun") .. ")"
		end
		inst = suivant
	end
	return inst, nil
end

local function attendreGui(chemin: string, delai: number): (Instance?, string?)
	local limite = os.clock() + delai
	while true do
		local o, err = chercherGui(chemin)
		if o or os.clock() >= limite then
			return o, err
		end
		task.wait(0.1)
	end
end

-- Pourquoi un objet d'interface n'est pas affiché (nil = il est à l'écran).
local function raisonInvisible(o: GuiObject): string?
	local x: Instance? = o
	local dansEcran = false
	while x do
		if x:IsA("GuiObject") and not x.Visible then
			return "« " .. x.Name .. " » a Visible = false"
		elseif x:IsA("LayerCollector") then
			if not x.Enabled then
				return "« " .. x.Name .. " » a Enabled = false"
			end
			dansEcran = x:IsA("ScreenGui")
			break
		end
		x = x.Parent
	end
	if not dansEcran then
		return "pas dans un ScreenGui"
	end
	if o.AbsoluteSize.X < 1 or o.AbsoluteSize.Y < 1 then
		return "taille nulle à l'écran"
	end
	return nil
end

-- Haut-gauche de l'écran dans le repère des AbsolutePosition (la barre du haut de Roblox).
local function barreDuHaut(): Vector2
	local hautGauche = game:GetService("GuiService"):GetGuiInset()
	return hautGauche
end

local entreeVirtuelle: any = nil
local function entree(): any
	if not entreeVirtuelle then
		entreeVirtuelle = game:GetService("UserInputService"):CreateVirtualInput()
	end
	if not entreeVirtuelle then
		error("ce Studio ne sait pas simuler les entrées (UserInputService:CreateVirtualInput indisponible) : mets Roblox Studio à jour", 0)
	end
	return entreeVirtuelle
end

local BOUTONS_SOURIS = {
	gauche = Enum.UserInputType.MouseButton1,
	droit = Enum.UserInputType.MouseButton2,
	milieu = Enum.UserInputType.MouseButton3,
}

local function racineDuPerso(): BasePart?
	local perso = joueurLocal().Character
	local r = perso and perso:FindFirstChild("HumanoidRootPart")
	return if r and r:IsA("BasePart") then r else nil
end

-- « le personnage a bougé de 12,3 studs » (après une action), ou rien.
local function deplacement(avant: Vector3?): string
	local r = racineDuPerso()
	if not avant or not r then
		return ""
	end
	local d = (r.Position - avant).Magnitude
	if d < 0.2 then
		return " ; le personnage n'a pas bougé"
	end
	return " ; le personnage a bougé de " .. arrondir(d, 1) .. " studs"
end

local function codeTouche(nom: string): Enum.KeyCode?
	local ok, k = pcall(function()
		return (Enum.KeyCode :: any)[nom]
	end)
	return if ok then k else nil
end

local function actionTouche(e: any): (boolean, string)
	local touches = {}
	for _, nom in (e.touches or {}) :: { any } do
		local k = codeTouche(tostring(nom))
		if not k then
			return false, "touche inconnue : « " .. tostring(nom) .. " » (noms de Enum.KeyCode : W, A, S, D, Space, LeftShift, E, One, Return, Escape…)"
		end
		table.insert(touches, k)
	end
	if #touches == 0 then
		return false, "aucune touche"
	end
	local vi = entree()
	local pendant = math.clamp(tonumber(e.pendant) or 0.1, 0, 30)
	local fois = math.clamp(math.floor(tonumber(e.fois) or 1), 1, 50)
	local zone = game:GetService("UserInputService"):GetFocusedTextBox()
	local r = racineDuPerso()
	local avant = r and r.Position
	for n = 1, fois do
		for _, k in touches do
			vi:SendKey(true, k)
		end
		task.wait(pendant)
		for i = #touches, 1, -1 do
			vi:SendKey(false, touches[i])
		end
		if n < fois then
			task.wait(0.08)
		end
	end
	task.wait(0.1)
	local noms = {}
	for _, k in touches do
		table.insert(noms, k.Name)
	end
	local texte = table.concat(noms, "+") .. (if fois > 1 then " ×" .. fois else "") .. (if pendant > 0.15 then " pendant " .. pendant .. " s" else "")
	if zone then
		texte ..= " ; ⚠ la zone de texte « " .. cheminGui(zone) .. " » avait le focus (les touches y sont allées)"
	end
	return true, texte .. deplacement(avant)
end

local function cliquerA(pos: Vector2, bouton: string?)
	local vi = entree()
	local b = BOUTONS_SOURIS[bouton or "gauche"] or Enum.UserInputType.MouseButton1
	vi:SendMousePosition(pos)
	task.wait()
	vi:SendMouseButton(pos, b, true)
	task.wait(0.05)
	vi:SendMouseButton(pos, b, false)
end

-- Premier objet qui prend les clics au-dessus de `o` à ce point : un bouton ou une zone de texte.
-- (Vérifié dans Studio : un Frame avec Active = true par-dessus ne bloque PAS le clic d'un bouton.)
local function cachePar(o: GuiObject, point: Vector2): GuiObject?
	local pg = playerGui()
	if not pg then
		return nil
	end
	for _, x in pg:GetGuiObjectsAtPosition(point.X, point.Y) do
		if x == o or x:IsDescendantOf(o) then
			return nil
		end
		if x:IsA("GuiButton") or x:IsA("TextBox") then
			return x
		end
	end
	return nil
end

local function actionClic(e: any): (boolean, string)
	local vp = workspace.CurrentCamera.ViewportSize
	local barre = barreDuHaut()
	if type(e.cible) == "table" then
		-- Position à l'écran : fractions (0 à 1) ou pixels.
		local x, y = tonumber(e.cible[1]) or 0.5, tonumber(e.cible[2]) or 0.5
		local pos = Vector2.new(if x <= 1 then x * vp.X else x, if y <= 1 then y * vp.Y else y)
		local pg = playerGui()
		local dessous = if pg then pg:GetGuiObjectsAtPosition(pos.X - barre.X, pos.Y - barre.Y) else {}
		cliquerA(pos, e.bouton)
		task.wait(0.1)
		local sur = if dessous[1] then " sur « " .. cheminGui(dessous[1]) .. " »" else " (pas d'interface à cet endroit : clic dans le monde 3D)"
		return true, "clic à (" .. math.floor(pos.X) .. ", " .. math.floor(pos.Y) .. ") px" .. sur
	end
	local delai = math.clamp(tonumber(e.attendre) or 5, 0, 60)
	local limite = os.clock() + delai
	local trouve, err = attendreGui(tostring(e.cible), delai)
	if not trouve then
		return false, err or "introuvable"
	end
	if not trouve:IsA("GuiObject") then
		return false, "« " .. cheminGui(trouve) .. " » n'est pas un objet d'interface (" .. trouve.ClassName .. ")"
	end
	local o = trouve :: GuiObject
	local nom = "« " .. cheminGui(o) .. " »"
	local raison = raisonInvisible(o)
	while raison and os.clock() < limite do
		task.wait(0.1)
		raison = raisonInvisible(o)
	end
	if raison then
		return false, nom .. " n'est pas affiché : " .. raison
	end
	local centre = o.AbsolutePosition + o.AbsoluteSize / 2
	local pos = centre + barre
	if pos.X < 0 or pos.Y < 0 or pos.X > vp.X or pos.Y > vp.Y then
		return false, nom .. " est hors de l'écran (centre à " .. math.floor(pos.X) .. ", " .. math.floor(pos.Y) .. " px ; écran " .. math.floor(vp.X) .. "×" .. math.floor(vp.Y) .. ")"
	end
	local cache = cachePar(o, centre)
	local recu = false
	local connexions = {}
	-- Un bouton compte comme cliqué seulement s'il se déclenche vraiment (Activated / clic droit) :
	-- InputBegan arrive aussi aux objets cachés sous un autre (vérifié dans Studio).
	if o:IsA("GuiButton") then
		local signal = if e.bouton == "droit" then o.MouseButton2Click else o.Activated
		table.insert(connexions, (signal :: RBXScriptSignal):Connect(function()
			recu = true
		end))
	else
		table.insert(connexions, o.InputBegan:Connect(function(i: InputObject)
			local t = i.UserInputType
			if t == Enum.UserInputType.MouseButton1 or t == Enum.UserInputType.MouseButton2 or t == Enum.UserInputType.MouseButton3 or t == Enum.UserInputType.Touch then
				recu = true
			end
		end))
	end
	cliquerA(pos, e.bouton)
	local fin = os.clock() + 0.5
	while not recu and os.clock() < fin do
		task.wait()
	end
	for _, c in connexions do
		c:Disconnect()
	end
	if recu then
		return true, nom .. " a reçu le clic"
	end
	if cache then
		return false, nom .. " n'a pas reçu le clic : caché par « " .. cheminGui(cache) .. " » (" .. cache.ClassName .. ")"
	end
	return false, nom .. " n'a pas reçu le clic (" .. (if o:IsA("GuiButton") then "Activated jamais déclenché : un autre objet le recouvre ?" else o.ClassName .. " n'est pas un bouton : utilise un TextButton ou un ImageButton") .. ")"
end

local function actionTaper(e: any): (boolean, string)
	local UIS = game:GetService("UserInputService")
	local vi = entree()
	if type(e.dans) == "string" then
		local trouve, err = attendreGui(e.dans, math.clamp(tonumber(e.attendre) or 5, 0, 60))
		if not trouve then
			return false, err or "introuvable"
		end
		if not trouve:IsA("TextBox") then
			return false, "« " .. cheminGui(trouve) .. " » n'est pas une zone de texte (TextBox) mais un " .. trouve.ClassName
		end
		local raison = raisonInvisible(trouve)
		if raison then
			return false, "« " .. cheminGui(trouve) .. " » n'est pas affichée : " .. raison
		end
		trouve:CaptureFocus()
		task.wait(0.05)
	end
	local zone = UIS:GetFocusedTextBox()
	if not zone then
		return false, "aucune zone de texte n'a le focus : précise « dans »"
	end
	vi:SendTextInput(tostring(e.texte or ""))
	task.wait(0.05)
	local texte = zone.Text
	local valide: boolean? = nil
	if e.entree then
		local c = zone.FocusLost:Connect(function(parEntree: boolean)
			valide = parEntree
		end)
		vi:SendKey(true, Enum.KeyCode.Return)
		vi:SendKey(false, Enum.KeyCode.Return)
		local fin = os.clock() + 0.5
		while valide == nil and os.clock() < fin do
			task.wait()
		end
		c:Disconnect()
	end
	local suite = if e.entree then (if valide then ", validé avec Entrée" else ", Entrée envoyée (la zone n'a pas perdu le focus)") else ""
	return true, "« " .. cheminGui(zone) .. " » contient « " .. string.sub(texte, 1, 200) .. " »" .. suite
end

local function actionAller(e: any): (boolean, string)
	local perso = joueurLocal().Character
	local hum = perso and perso:FindFirstChildOfClass("Humanoid")
	local racine = racineDuPerso()
	if not hum or not racine then
		return false, "le joueur n'a pas de personnage"
	end
	local but: Vector3
	if type(e.vers) == "table" then
		but = Vector3.new(tonumber(e.vers[1]) or 0, tonumber(e.vers[2]) or 0, tonumber(e.vers[3]) or 0)
	else
		local o, err = chercherCible(tostring(e.vers))
		if not o then
			return false, err or "introuvable"
		end
		if o:IsA("BasePart") then
			but = o.Position
		elseif o:IsA("Model") then
			but = o:GetPivot().Position
		else
			return false, "« " .. o:GetFullName() .. " » n'a pas de position (ni pièce ni modèle)"
		end
	end
	local depart = racine.Position
	local delai = math.clamp(tonumber(e.delai) or 10, 1, 60)
	local limite = os.clock() + delai
	local function reste(): number
		local p = racine.Position
		return (Vector3.new(but.X, 0, but.Z) - Vector3.new(p.X, 0, p.Z)).Magnitude
	end
	-- MoveTo abandonne tout seul au bout de 8 s : on le relance jusqu'au délai.
	while reste() > 3 and os.clock() < limite do
		local fini = false
		local c = hum.MoveToFinished:Connect(function()
			fini = true
		end)
		hum:MoveTo(but)
		while not fini and os.clock() < limite do
			task.wait(0.05)
		end
		c:Disconnect()
		if fini and reste() > 3 then
			task.wait(0.1)
		end
	end
	local parcouru = arrondir((racine.Position - depart).Magnitude, 1)
	if reste() <= 3 then
		return true, "arrivé (" .. parcouru .. " studs parcourus)"
	end
	hum:MoveTo(racine.Position)
	return false, "pas arrivé en " .. delai .. " s : bloqué à " .. arrondir(reste(), 1) .. " studs du but (obstacle, trou, trop loin ?), " .. parcouru .. " studs parcourus"
end

-- Problèmes visibles de l'interface sur cet écran (appareil simulé) : hors de l'écran, trop petit
-- pour un doigt, texte coupé, bouton caché par un autre.
local IGNORES_AUDIT = { TouchGui = true, Freecam = true, BubbleChat = true }
-- Taille minimale d'un bouton pour un doigt (repère des guides tactiles : 44 à 48 px).
local TAILLE_DOIGT = 44

-- Premier parent avec ClipsDescendants qui coupe une partie de l'objet (pas une ScrollingFrame : elle défile).
local function rognePar(o: GuiObject): GuiObject?
	local p, t = o.AbsolutePosition, o.AbsoluteSize
	local parent = o.Parent
	while parent and not parent:IsA("LayerCollector") do
		if parent:IsA("ScrollingFrame") then
			return nil
		end
		if parent:IsA("GuiObject") and parent.ClipsDescendants then
			local pp, pt = parent.AbsolutePosition, parent.AbsoluteSize
			if p.X < pp.X - 2 or p.Y < pp.Y - 2 or p.X + t.X > pp.X + pt.X + 2 or p.Y + t.Y > pp.Y + pt.Y + 2 then
				return parent
			end
		end
		parent = parent.Parent
	end
	return nil
end

local function auditInterface(): any
	local pg = playerGui()
	if not pg then
		return { problemes = { "pas de PlayerGui" }, boutons = 0 }
	end
	local UIS = game:GetService("UserInputService")
	local vp = workspace.CurrentCamera.ViewportSize
	local barre = barreDuHaut()
	local tactile = UIS.TouchEnabled
	local problemes, total, boutons = {}, 0, 0
	local function signaler(texte: string)
		total += 1
		if #problemes < 15 then
			table.insert(problemes, texte)
		end
	end
	for _, o in pg:GetDescendants() do
		if not o:IsA("GuiObject") then
			continue
		end
		local sg = o:FindFirstAncestorWhichIsA("LayerCollector")
		if not sg or IGNORES_AUDIT[sg.Name] or raisonInvisible(o) then
			continue
		end
		local nom = "« " .. cheminGui(o) .. " »"
		local p, t = o.AbsolutePosition + barre, o.AbsoluteSize
		local defile = o:FindFirstAncestorWhichIsA("ScrollingFrame") ~= nil
		if not defile then
			local cotes = {}
			if p.X < -2 then
				table.insert(cotes, "gauche")
			end
			if p.X + t.X > vp.X + 2 then
				table.insert(cotes, "droite")
			end
			if p.Y < -2 then
				table.insert(cotes, "haut")
			end
			if p.Y + t.Y > vp.Y + 2 then
				table.insert(cotes, "bas")
			end
			if #cotes > 0 then
				signaler(nom .. " dépasse de l'écran (" .. table.concat(cotes, ", ") .. ")")
			end
		end
		if (o:IsA("TextLabel") or o:IsA("TextButton")) and not (o :: any).TextScaled and (o :: any).Text ~= "" and not (o :: any).TextFits then
			signaler(nom .. " : texte coupé (« " .. string.sub((o :: any).Text, 1, 40) .. " » ne tient pas)")
		end
		if o:IsA("GuiButton") or o:IsA("TextBox") or (o:IsA("TextLabel") and (o :: any).Text ~= "") then
			local rogneur = rognePar(o)
			if rogneur then
				signaler(nom .. " est rogné par « " .. cheminGui(rogneur) .. " » (ClipsDescendants)")
			end
		end
		if o:IsA("GuiButton") or o:IsA("TextBox") then
			boutons += 1
			if tactile and (t.X < TAILLE_DOIGT or t.Y < TAILLE_DOIGT) then
				signaler(nom .. " : trop petit pour un doigt (" .. math.floor(t.X) .. "×" .. math.floor(t.Y) .. " px)")
			end
			local cache = cachePar(o, o.AbsolutePosition + t / 2)
			if cache then
				signaler(nom .. " est caché par « " .. cheminGui(cache) .. " »" .. (if cache:FindFirstAncestor("TouchGui") then " (commandes tactiles de Roblox)" else ""))
			end
		end
	end
	return { problemes = problemes, total = total, boutons = boutons }
end

local function infosAppareil(): any
	local UIS = game:GetService("UserInputService")
	local vp = workspace.CurrentCamera.ViewportSize
	return {
		vue = { math.floor(vp.X), math.floor(vp.Y) },
		tactile = UIS.TouchEnabled,
		clavier = UIS.KeyboardEnabled,
		souris = UIS.MouseEnabled,
		manette = UIS.GamepadEnabled,
		tele = game:GetService("GuiService"):IsTenFootInterface(),
	}
end

-- Résumé d'une série de mesures.
local function resumer(serie: { number }): any
	if #serie == 0 then
		return nil
	end
	local somme, mini, maxi = 0, math.huge, -math.huge
	for _, v in serie do
		somme += v
		mini = math.min(mini, v)
		maxi = math.max(maxi, v)
	end
	return { moy = arrondir(somme / #serie, 1), min = arrondir(mini, 1), max = arrondir(maxi, 1), debut = arrondir(serie[1], 1), fin = arrondir(serie[#serie], 1) }
end

-- Mesures de vitesse : images par seconde (serveur = Heartbeat, client = RenderStepped), pire image,
-- mémoire, nombre d'objets, réseau, et pour le client : dessins, triangles, ping.
local function nouveauMesureur(client: boolean): any
	local Stats = game:GetService("Stats")
	local m: any = {}
	local function vider()
		m.images, m.memoire, m.objets, m.reseau, m.dessins, m.triangles, m.ping = {}, {}, {}, {}, {}, {}, {}
		m.pire, m.compte, m.depuis = 0, 0, os.clock()
	end
	vider()
	local signal = if client then RunService.RenderStepped else RunService.Heartbeat
	signal:Connect(function(dt: number)
		m.compte += 1
		if dt > m.pire then
			m.pire = dt
		end
		local t = os.clock()
		if t - m.depuis >= 0.5 then
			if #m.images < 1000 then
				table.insert(m.images, m.compte / (t - m.depuis))
			end
			m.compte, m.depuis = 0, t
		end
	end)
	task.spawn(function()
		while true do
			pcall(function()
				if #m.memoire < 600 then
					table.insert(m.memoire, Stats:GetTotalMemoryUsageMb())
					table.insert(m.objets, Stats.InstanceCount)
					table.insert(m.reseau, if client then Stats.DataReceiveKbps else Stats.DataSendKbps)
					if client then
						table.insert(m.dessins, Stats.SceneDrawcallCount)
						table.insert(m.triangles, Stats.SceneTriangleCount)
						table.insert(m.ping, joueurLocal():GetNetworkPing() * 1000)
					end
				end
			end)
			task.wait(1)
		end
	end)
	return {
		vider = vider,
		resume = function(): any
			return {
				images = resumer(m.images),
				pire = arrondir(m.pire * 1000, 0),
				memoire = resumer(m.memoire),
				objets = resumer(m.objets),
				reseau = resumer(m.reseau),
				dessins = resumer(m.dessins),
				triangles = resumer(m.triangles),
				ping = resumer(m.ping),
			}
		end,
	}
end

-- Étapes avec du code (code / verifier / attendre_que) : la fonction n° i du module du scénario,
-- appelée avec `lupo`. Côté serveur, lupo.reussi / lupo.rate / lupo.verifier terminent tout le test
-- (FIN_TEST) ; côté client, ils terminent l'étape.
local function etapeCode(e: any, fonctions: any, lupo: any): (boolean, string)
	local fn = type(fonctions) == "table" and fonctions[e.i]
	if type(fn) ~= "function" then
		return false, "code de l'étape introuvable dans le module du scénario"
	end
	local function lancer(): (string, any)
		local ok, r = xpcall(fn, function(err)
			if err == FIN_TEST or (type(err) == "table" and err.lupo) then
				return err
			end
			return pileSansPlugin(err)
		end, lupo)
		if ok then
			return "ok", r
		end
		if r == FIN_TEST then
			error(FIN_TEST, 0)
		end
		if type(r) == "table" and r.lupo then
			return r.lupo, r.m
		end
		return "erreur", r
	end
	if e.type == "code" then
		local s, r = lancer()
		if s == "ok" then
			return true, if r ~= nil then "renvoie " .. decrireValeur(r, 1) else "fait"
		elseif s == "reussi" then
			return true, tostring(r or "réussi")
		elseif s == "rate" then
			return false, tostring(r or "raté")
		end
		return false, "erreur : " .. tostring(r)
	end
	local debut = os.clock()
	local delai = if e.type == "attendre_que" then math.clamp(tonumber(e.delai) or 10, 0, 120) else 0
	local derniere: any = nil
	while true do
		local s, r = lancer()
		if (s == "ok" and r) or s == "reussi" then
			return true, if e.type == "attendre_que" then "vrai après " .. arrondir(os.clock() - debut, 1) .. " s" else "vrai"
		elseif s == "rate" then
			return false, tostring(r or "raté")
		elseif s == "erreur" then
			derniere = r
		end
		if os.clock() - debut >= delai then
			local quoi = if type(e.message) == "string" and e.message ~= "" then e.message else "« " .. tostring(e.expression) .. " » " .. (if derniere then "est en erreur" else "est faux")
			local attendu = if e.type == "attendre_que" then " (attendu " .. delai .. " s)" else ""
			return false, quoi .. attendu .. (if derniere then " : " .. tostring(derniere) else "")
		end
		task.wait(0.1)
	end
end

local function attendrePerso(j: Player?, delai: number?): Model?
	local limite = os.clock() + (delai or 15)
	while j and not (j.Character and j.Character:FindFirstChildOfClass("Humanoid")) and os.clock() < limite do
		task.wait(0.1)
	end
	return if j then j.Character else nil
end

-- `lupo` du client (étapes « cote: client ») : son joueur, son interface, et ses actions.
local function lupoClient(): any
	local lupo = {}
	function lupo.joueur(): Player
		return joueurLocal()
	end
	function lupo.personnage(delai: number?): Model?
		return attendrePerso(joueurLocal(), delai)
	end
	function lupo.gui(chemin: string): Instance?
		return (chercherGui(chemin))
	end
	function lupo.trouver(chemin: string): Instance?
		return (chercherCible(chemin))
	end
	function lupo.attendre(s: number?)
		return task.wait(s)
	end
	function lupo.verifier(condition: any, m: any)
		if not condition then
			error({ lupo = "rate", m = m or "vérification ratée" }, 0)
		end
		return condition
	end
	function lupo.rate(m: any)
		error({ lupo = "rate", m = m }, 0)
	end
	function lupo.reussi(m: any)
		error({ lupo = "reussi", m = m }, 0)
	end
	local function agir(f: (any) -> (boolean, string), e: any): string
		local ok, message = f(e)
		if not ok then
			error({ lupo = "rate", m = message }, 0)
		end
		return message
	end
	function lupo.touche(touches: any, pendant: number?)
		return agir(actionTouche, { touches = if type(touches) == "table" then touches else { touches }, pendant = pendant })
	end
	function lupo.clic(cible: any, bouton: string?)
		return agir(actionClic, { cible = cible, bouton = bouton })
	end
	function lupo.taper(texte: string, dans: string?, valider: boolean?)
		return agir(actionTaper, { texte = texte, dans = dans, entree = valider })
	end
	function lupo.aller(vers: any, delai: number?)
		return agir(actionAller, { vers = vers, delai = delai })
	end
	return lupo
end

local modulesScenario: { [string]: any } = {}

local function fonctionsScenario(nom: any): (any, string?)
	if type(nom) ~= "string" then
		return nil, "pas de code dans ce scénario"
	end
	if modulesScenario[nom] then
		return modulesScenario[nom], nil
	end
	local m = game:GetService("ReplicatedStorage"):WaitForChild(nom, 10)
	if not m or not m:IsA("ModuleScript") then
		return nil, "module du scénario introuvable"
	end
	local ok, r = pcall(require, m)
	if not ok then
		return nil, "le code du scénario ne se charge pas (erreur de syntaxe ?) : " .. tostring(r)
	end
	modulesScenario[nom] = r
	return r, nil
end

local function executerEtapeClient(e: any): (boolean, string)
	if e.type == "touche" then
		return actionTouche(e)
	elseif e.type == "clic" then
		return actionClic(e)
	elseif e.type == "taper" then
		return actionTaper(e)
	elseif e.type == "aller" then
		return actionAller(e)
	elseif e.type == "audit" then
		local a = auditInterface()
		if #a.problemes == 0 then
			return true, "aucun problème (" .. a.boutons .. " bouton(s) affiché(s))"
		end
		return true, a.total .. " problème(s) : " .. table.concat(a.problemes, " ; ")
	elseif e.type == "code" or e.type == "verifier" or e.type == "attendre_que" then
		local fonctions, err = fonctionsScenario(e.module)
		if not fonctions then
			return false, err or "module introuvable"
		end
		return etapeCode(e, fonctions, lupoClient())
	end
	return false, "étape inconnue : " .. tostring(e.type)
end

local function testServeur(args: any)
	local StudioTestService = game:GetService("StudioTestService")
	local Players = game:GetService("Players")
	local debut = os.clock()
	-- Temps des lignes = secondes depuis le lancement du test (même zéro pour le serveur et les clients).
	local zero = tonumber(args.zero) or maintenant()
	local mesureur = nouveauMesureur(false)
	-- Joueurs numérotés dans l'ordre d'arrivée (joueur 1, joueur 2…).
	local ordre: { Player } = {}
	local function ajouterJoueur(j: Player)
		if not table.find(ordre, j) then
			table.insert(ordre, j)
		end
	end
	for _, j in Players:GetPlayers() do
		ajouterJoueur(j)
	end
	Players.PlayerAdded:Connect(ajouterJoueur)
	local prets: { [Player]: any } = {}

	local logs = {}
	local function noter(message: string, typ: Enum.MessageType, quand: number?)
		if #logs < 400 then
			local t = math.max(0, (quand or maintenant()) - zero)
			table.insert(logs, { t = math.floor(t * 10) / 10, n = niveauLog(typ), m = string.sub(message, 1, 2000) })
		end
	end
	-- Ce qui a été écrit avant le chargement du plugin (avec son heure), puis la suite en direct.
	pcall(function()
		for _, e in LogService:GetLogHistory() do
			if e.timestamp >= (args.debut or math.huge) then
				noter(e.message, e.messageType, e.timestamp)
			end
		end
	end)
	local connexion = LogService.MessageOut:Connect(function(message: string, typ: Enum.MessageType)
		noter(message, typ)
	end)
	-- Les clients ne reçoivent pas les arguments du test et ne peuvent pas parler à Lupo (HTTP réservé
	-- au serveur) : on marque la partie (attributs de Workspace), ils renvoient leur sortie par un
	-- RemoteEvent et jouent les étapes du scénario par un RemoteFunction.
	-- Tout ça n'existe que dans la copie de test, jamais dans la place.
	local relais = Instance.new("RemoteEvent")
	relais.Name = "LupoTestRelais"
	relais.OnServerEvent:Connect(function(joueur: Player, lignes: any)
		if type(lignes) ~= "table" then
			return
		end
		if lignes.pret == true then
			prets[joueur] = if type(lignes.infos) == "table" then lignes.infos else {}
			return
		end
		local n = table.find(ordre, joueur) or 1
		for _, l in lignes do
			if #logs < 400 and type(l) == "table" and type(l.m) == "string" then
				table.insert(logs, { t = tonumber(l.t) or 0, n = tostring(l.n), m = string.sub(l.m, 1, 2000), c = true, j = n })
			end
		end
	end)
	relais.Parent = game:GetService("ReplicatedStorage")
	local relaisScenario = Instance.new("RemoteFunction")
	relaisScenario.Name = NOM_RELAIS_SCENARIO
	relaisScenario.Parent = game:GetService("ReplicatedStorage")
	pcall(function()
		workspace:SetAttribute("LupoTest", args.test)
		workspace:SetAttribute("LupoDebut", args.debut)
		workspace:SetAttribute("LupoZero", zero)
	end)

	local statut, message, explicite = "reussi", nil :: string?, false
	local function verdict(s: string, m: any)
		statut, message, explicite = s, if m ~= nil then tostring(m) else nil, true
		error(FIN_TEST, 0)
	end

	-- Joueur n° n (1 = le premier arrivé), attendu jusqu'à `delai` secondes.
	local function joueurNumero(n: number, delai: number?): Player?
		local limite = os.clock() + (delai or 15)
		while not ordre[n] and os.clock() < limite do
			task.wait(0.1)
		end
		return ordre[n]
	end
	-- Demande au client d'un joueur (réponse, ou nil + raison au bout de `delai` secondes).
	local function demanderClient(j: Player, e: any, delai: number): (any, string?)
		local fini, rep, err = false, nil, nil
		task.spawn(function()
			local ok, r = pcall(function()
				return relaisScenario:InvokeClient(j, e)
			end)
			if ok then
				rep = r
			else
				err = tostring(r)
			end
			fini = true
		end)
		local limite = os.clock() + delai
		while not fini and os.clock() < limite do
			task.wait(0.05)
		end
		if not fini then
			return nil, "pas de réponse en " .. delai .. " s"
		end
		return rep, err
	end
	-- Étape jouée par le client d'un joueur (touche, clic, texte, déplacement, code côté client…).
	local function actionClient(e: any): (boolean, string)
		local n = tonumber(e.joueur) or 1
		local j = joueurNumero(n, 30)
		if not j then
			return false, "le joueur " .. n .. " n'est pas dans la partie (" .. #ordre .. " joueur(s))"
		end
		local limite = os.clock() + 20
		while not prets[j] and os.clock() < limite do
			task.wait(0.1)
		end
		if not prets[j] then
			return false, "le client du joueur " .. n .. " ne répond pas"
		end
		local delai = 15 + (tonumber(e.delai) or 0) + (tonumber(e.attendre) or 0) + (tonumber(e.pendant) or 0) * (tonumber(e.fois) or 1)
		local rep, err = demanderClient(j, e, delai)
		if type(rep) ~= "table" then
			return false, "le client du joueur " .. n .. " : " .. tostring(err or "réponse illisible")
		end
		return rep.ok == true, tostring(rep.message or "")
	end

	local lupo = {}
	function lupo.reussi(m: any)
		verdict("reussi", m)
	end
	function lupo.rate(m: any)
		verdict("rate", m)
	end
	function lupo.verifier(condition: any, m: any)
		if not condition then
			verdict("rate", m or "vérification ratée")
		end
		return condition
	end
	function lupo.attendre(s: number?)
		return task.wait(s)
	end
	-- lupo.joueur(n) : joueur n° n (défaut 1). Ancien usage lupo.joueur(délai) gardé (nombre > 8).
	function lupo.joueur(n: number?, delai: number?): Player?
		if n and n > 8 then
			return joueurNumero(1, n)
		end
		return joueurNumero(n or 1, delai)
	end
	function lupo.joueurs(): { Player }
		return table.clone(ordre)
	end
	function lupo.personnage(n: number?, delai: number?): Model?
		if n and n > 8 then
			n, delai = 1, n
		end
		return attendrePerso(joueurNumero(n or 1, delai), delai)
	end
	function lupo.trouver(chemin: string): Instance?
		return (chercherCible(chemin))
	end
	-- Actions d'un joueur depuis le code du test : RATÉ si l'action échoue, sinon le compte rendu.
	local function agir(e: any): string
		local ok, m = actionClient(e)
		if not ok then
			verdict("rate", "joueur " .. tostring(e.joueur) .. " : " .. m)
		end
		return m
	end
	function lupo.touche(n: number, touches: any, pendant: number?)
		return agir({ type = "touche", joueur = n, touches = if type(touches) == "table" then touches else { touches }, pendant = pendant })
	end
	function lupo.clic(n: number, cible: any, bouton: string?)
		return agir({ type = "clic", joueur = n, cible = cible, bouton = bouton })
	end
	function lupo.taper(n: number, texte: string, dans: string?, valider: boolean?)
		return agir({ type = "taper", joueur = n, texte = texte, dans = dans, entree = valider })
	end
	function lupo.aller(n: number, vers: any, delai: number?)
		return agir({ type = "aller", joueur = n, vers = vers, delai = delai })
	end

	local duree = math.clamp(tonumber(args.duree) or 0, 1, 300)
	local nbJoueurs = math.clamp(tonumber(args.joueurs) or 1, 1, 8)
	-- Attendre que les clients des joueurs soient prêts (plusieurs fenêtres : peut être long) ; ce
	-- temps ne compte pas dans la durée du test. Partie sans joueur (mode serveur) : rien à attendre.
	local joueursManquants: string? = nil
	if RunService:IsRunMode() == false or #ordre > 0 or nbJoueurs > 1 or type(args.scenario) == "table" then
		local function nombrePrets(): number
			local n = 0
			for k = 1, nbJoueurs do
				if ordre[k] and prets[ordre[k]] then
					n += 1
				end
			end
			return n
		end
		local limite = os.clock() + (if nbJoueurs > 1 then 90 else 30)
		while nombrePrets() < nbJoueurs and os.clock() < limite do
			task.wait(0.1)
		end
		if nombrePrets() < nbJoueurs then
			joueursManquants = nombrePrets() .. " joueur(s) prêt(s) sur " .. nbJoueurs .. " (" .. #ordre .. " arrivé(s) dans la partie)"
		end
	end
	task.wait(math.clamp(tonumber(args.attente) or 1, 0, 30)) -- laisser démarrer les scripts du jeu
	mesureur.vider()
	for _, j in ordre do
		task.spawn(demanderClient, j, { type = "mesures", vider = true }, 3)
	end
	local resultats: { any } = {}

	-- Déroulé du scénario : une étape après l'autre ; la première ratée arrête tout (RATÉ).
	local function deroulerScenario(etapes: { any })
		local fonctions: any = nil
		if type(args.moduleScenario) == "string" then
			local f, err = fonctionsScenario(args.moduleScenario)
			if not f then
				verdict("rate", err)
			end
			fonctions = f
		end
		for _, e in etapes do
			local r: any = { i = e.i, t = arrondir(maintenant() - zero, 1) }
			table.insert(resultats, r)
			local debutEtape = os.clock()
			local okE, texte = false, ""
			local okP, err = pcall(function()
				if e.type == "attendre" then
					task.wait(math.clamp(tonumber(e.secondes) or 1, 0, 120))
					okE, texte = true, "attendu"
				elseif (e.type == "code" or e.type == "verifier" or e.type == "attendre_que") and e.cote ~= "client" then
					okE, texte = etapeCode(e, fonctions, lupo)
				else
					e.module = args.moduleScenario
					okE, texte = actionClient(e)
				end
			end)
			r.duree = arrondir(os.clock() - debutEtape, 2)
			if not okP then
				if err == FIN_TEST then
					r.ok, r.message = statut ~= "rate", message or (if statut == "rate" then "raté" else "réussi")
					error(FIN_TEST, 0)
				end
				r.ok, r.message = false, "erreur de Lupo : " .. tostring(err)
			else
				r.ok, r.message = okE, texte
			end
			if not r.ok then
				verdict("rate", "étape " .. tostring(e.i) .. (if type(e.nom) == "string" then " « " .. e.nom .. " »" else "") .. " : " .. tostring(r.message))
			end
		end
	end

	local fini = false
	local fn: any = nil
	if joueursManquants and (type(args.scenario) == "table" or nbJoueurs > 1) then
		local pourquoi = if nbJoueurs > 1
			then "les fenêtres des joueurs n'ont pas rejoint la partie (Studio ouvre une fenêtre par joueur : l'utilisateur ne doit pas les fermer pendant le test ; sinon vérifier que « Test → Clients et serveurs » avec " .. nbJoueurs .. " joueurs marche à la main)"
			else "le client de test ne répond pas"
		statut, message, explicite = "rate", "Joueurs pas prêts : " .. joueursManquants .. " — " .. pourquoi .. ".", true
		fini = true
	elseif type(args.module) == "string" then
		-- loadstring est interdit aux plugins dans la partie : le test arrive dans un ModuleScript
		-- temporaire (posé dans la place d'édition juste avant le lancement, copié dans la partie).
		local module = game:GetService("ServerStorage"):FindFirstChild(args.module)
		local okR, f = false, nil :: any
		if module and module:IsA("ModuleScript") then
			okR, f = pcall(require, module)
			module:Destroy()
		end
		if not okR or type(f) ~= "function" then
			statut, message, explicite = "rate", "Le test n'a pas pu être chargé (erreur de syntaxe ? voir la sortie) : " .. tostring(f), true
			fini = true
		else
			fn = f
		end
	elseif type(args.scenario) == "table" then
		fn = function()
			deroulerScenario(args.scenario)
		end
	end
	if fn then
		local fil = task.spawn(function()
			local ok, err = xpcall(fn, function(e)
				if e == FIN_TEST then
					return e
				end
				return pileSansPlugin(e)
			end, lupo)
			if not ok and err ~= FIN_TEST then
				statut, message, explicite = "rate", "Erreur dans le test : " .. tostring(err), true
			end
			fini = true
		end)
		local limite = os.clock() + duree
		while not fini and os.clock() < limite do
			task.wait(0.05)
		end
		if not fini then
			pcall(task.cancel, fil)
			statut, message, explicite = "temps", "Le test n'a pas fini en " .. duree .. " s.", true
		end
	elseif not fini then
		task.wait(duree) -- pas de code : on regarde seulement la sortie du jeu pendant `duree`
	end

	-- Mesures, appareils et interface de chaque joueur, puis le dernier paquet de la sortie des clients.
	local clients = {}
	for n, j in ordre do
		local c: any = { joueur = n, nom = j.Name, infos = prets[j] }
		if prets[j] then
			local infos = demanderClient(j, { type = "infos" }, 3)
			if type(infos) == "table" then
				c.infos = infos
			end
			local m = demanderClient(j, { type = "mesures" }, 3)
			c.mesures = if type(m) == "table" then m else nil
			if args.audit then
				local a = demanderClient(j, { type = "audit" }, 5)
				c.audit = if type(a) == "table" then a else nil
			end
		end
		table.insert(clients, c)
	end
	task.wait(1.2)
	connexion:Disconnect()
	StudioTestService:EndTest({
		statut = statut,
		message = message,
		explicite = explicite,
		logs = logs,
		duree = math.floor((os.clock() - debut) * 10) / 10,
		etapes = resultats,
		mesures = mesureur.resume(),
		clients = clients,
	})
end

-- Côté client : seulement si le serveur a marqué la partie comme un test Lupo (attribut de Workspace).
local function testClient()
	local limite = os.clock() + 15
	while workspace:GetAttribute("LupoTest") == nil and os.clock() < limite do
		task.wait(0.2)
	end
	if type(workspace:GetAttribute("LupoTest")) ~= "string" then
		return -- partie normale lancée par l'utilisateur
	end
	local ReplicatedStorage = game:GetService("ReplicatedStorage")
	local relais = ReplicatedStorage:WaitForChild("LupoTestRelais", 10)
	if not relais or not relais:IsA("RemoteEvent") then
		return
	end
	local mesureur = nouveauMesureur(true)
	local relaisScenario = ReplicatedStorage:WaitForChild(NOM_RELAIS_SCENARIO, 10)
	if relaisScenario and relaisScenario:IsA("RemoteFunction") then
		relaisScenario.OnClientInvoke = function(e: any): any
			if type(e) ~= "table" then
				return nil
			end
			if e.type == "mesures" then
				if e.vider then
					mesureur.vider()
					return { ok = true }
				end
				return mesureur.resume()
			elseif e.type == "audit" and e.joueur == nil then
				return auditInterface()
			elseif e.type == "infos" then
				return infosAppareil()
			end
			local okP, ok, texte = pcall(executerEtapeClient, e)
			if not okP then
				return { ok = false, message = "erreur dans le client : " .. tostring(ok) }
			end
			return { ok = ok, message = texte }
		end
	end
	local depuis = tonumber(workspace:GetAttribute("LupoDebut")) or 0
	-- Même zéro que le serveur : les lignes écrites avant le chargement du plugin gardent leur heure.
	local zero = tonumber(workspace:GetAttribute("LupoZero")) or maintenant()
	local paquet = {}
	local function noter(message: string, typ: Enum.MessageType, quand: number?)
		local t = math.max(0, (quand or maintenant()) - zero)
		table.insert(paquet, { t = math.floor(t * 10) / 10, n = niveauLog(typ), m = string.sub(message, 1, 2000) })
	end
	pcall(function()
		for _, e in LogService:GetLogHistory() do
			if e.timestamp >= depuis then
				noter(e.message, e.messageType, e.timestamp)
			end
		end
	end)
	LogService.MessageOut:Connect(function(message: string, typ: Enum.MessageType)
		noter(message, typ)
	end)
	-- La caméra n'a sa vraie taille qu'une fois la fenêtre affichée (1×1 avant).
	local limiteVue = os.clock() + 5
	while workspace.CurrentCamera.ViewportSize.X <= 1 and os.clock() < limiteVue do
		task.wait(0.1)
	end
	pcall(function()
		(relais :: RemoteEvent):FireServer({ pret = true, infos = infosAppareil() })
	end)
	while true do
		if #paquet > 0 then
			local envoi = paquet
			paquet = {}
			pcall(function()
				(relais :: RemoteEvent):FireServer(envoi)
			end)
		end
		task.wait(0.3)
	end
end


local function capturesClient()
	local relais = game:GetService("ReplicatedStorage"):WaitForChild(NOM_RELAIS_CAPTURE, 30)
	if relais and relais:IsA("RemoteFunction") then
		relais.OnClientInvoke = function(commande: any)
			if type(commande) == "table" and commande.type == "logs" then
				return logs(commande)
			end
			return capture(commande)
		end
	end
end

-- Pendant un test (Play), Studio lance aussi le plugin dans les copies serveur / client :
-- le Studio en mode édition parle à Lupo en continu ; la copie serveur d'une partie lancée par
-- l'utilisateur se connecte seulement pour les captures (lienPartie).
if not RunService:IsEdit() then
	if not RunService:IsServer() then
		task.spawn(capturesClient)
		testClient()
		return
	end
	local ok, args = pcall(function()
		return game:GetService("StudioTestService"):GetTestArgs()
	end)
	if ok and type(args) == "table" and args.lupo == true then
		-- Quoi qu'il arrive, la partie se termine (sinon Studio attendrait le verdict pour toujours).
		local okT, errT = pcall(testServeur, args)
		if not okT then
			pcall(function()
				game:GetService("StudioTestService"):EndTest({
					statut = "rate",
					message = "Erreur du plugin Lupo pendant le test : " .. tostring(errT),
					explicite = true,
					logs = {},
					duree = 0,
				})
			end)
		end
	else
		lienPartie()
	end
	return
end
local session = HttpService:GenerateGUID(false)
local actif = true

local VERT = Color3.fromRGB(76, 201, 127)
local ORANGE = Color3.fromRGB(235, 154, 69)
local GRIS = Color3.fromRGB(149, 140, 128)

-- Petit panneau d'état, ouvert par le bouton « Lupo » de l'onglet Plugins.
local barre = plugin:CreateToolbar("Lupo")
local bouton = barre:CreateButton("LupoEtat", "Connexion avec Lupo", "", "Lupo")
bouton.ClickableWhenViewportHidden = true

local fenetre = plugin:CreateDockWidgetPluginGui(
	"LupoEtat",
	DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, false, false, 280, 90, 220, 70)
)
fenetre.Title = "Lupo"

local texte = Instance.new("TextLabel")
texte.Size = UDim2.fromScale(1, 1)
texte.BackgroundColor3 = Color3.fromRGB(13, 11, 9)
texte.BorderSizePixel = 0
texte.Font = Enum.Font.GothamMedium
texte.TextSize = 14
texte.TextWrapped = true
texte.TextColor3 = GRIS
texte.Text = "Recherche de Lupo…"
texte.Parent = fenetre

bouton.Click:Connect(function()
	fenetre.Enabled = not fenetre.Enabled
end)
fenetre:GetPropertyChangedSignal("Enabled"):Connect(function()
	bouton:SetActive(fenetre.Enabled)
end)

local function afficher(message: string, couleur: Color3)
	texte.Text = message
	texte.TextColor3 = couleur
end

---------------------------------------------------------------------------
-- Synchro du code (Lupo → Studio, sens unique). Lupo envoie soit l'arbre complet du code
-- (on compare et on n'applique que la différence), soit une liste de changements.
---------------------------------------------------------------------------
local ScriptEditorService = game:GetService("ScriptEditorService")
local CollectionService = game:GetService("CollectionService")

local ADRESSE_MODELE = "http://localhost:{{PORT}}/lupo/modele"

type Stats = { crees: number, modifies: number, supprimes: number, erreurs: { string }, avertissements: { string } }

local derniereSynchro = ""
local nombreManuels = 0

local function noter(stats: Stats, message: string)
	if #stats.erreurs < 20 then
		table.insert(stats.erreurs, message)
	end
end

local function avertir(stats: Stats, message: string)
	if #stats.avertissements < 20 then
		table.insert(stats.avertissements, message)
	end
end

---------------------------------------------------------------------------
-- Surveillance : le code reçu de Lupo modifié, supprimé ou complété à la main dans Studio.
-- Lupo n'écrase rien tout de suite : il prévient (sortie de Studio, panneau Lupo, bouton Synchro)
-- et « Tout renvoyer » remet son code. Les vérifications comparent l'état (source attendue,
-- objets gérés) : elles marchent aussi avec les signaux différés de Studio.
---------------------------------------------------------------------------
type Manuel = { t: string, p: string, n: string? }

local geres: { [Instance]: string } = {} -- objet reçu de Lupo → chemin
local sourcesAttendues: { [Instance]: string } = {}
local nomsAttendus: { [Instance]: string } = {}
local nettoyes: { [Instance]: boolean } = {} -- dossiers dont Lupo supprime les objets inconnus
local connexionsSource: { [Instance]: RBXScriptConnection } = {}
local connexionsNom: { [Instance]: RBXScriptConnection } = {}
-- Propriétés « Ref » (attribut Rojo_Target_<Propriété> = Rojo_Id visé) : objet → { propriété → identifiant }.
local liens: { [Instance]: { [string]: string } } = {}
local connexionsRacines: { RBXScriptConnection } = {}
local manuels: { [Instance]: Manuel } = {}
local appliquant = false
local rapportPrevu = false
local dernierRapport: { any } = {}
local avertis: { [string]: boolean } = {}
local majPanneau: () -> () = function() end

-- Liste à envoyer : triée, sans les enfants d'un dossier supprimé.
local function listeManuels(): { any }
	local liste, supprimes = {}, {}
	for _, m in manuels do
		table.insert(liste, m)
		if m.t == "supprime" then
			supprimes[m.p] = true
		end
	end
	table.sort(liste, function(a, b)
		return a.p < b.p
	end)
	local gardes = {}
	for _, m in liste do
		local i, dansSupprime = 0, false
		while true do
			i = string.find(m.p, ".", i + 1, true)
			if not i then
				break
			end
			if supprimes[string.sub(m.p, 1, i - 1)] then
				dansSupprime = true
				break
			end
		end
		if not dansSupprime then
			table.insert(gardes, m)
		end
	end
	return gardes
end

local MESSAGES_MANUELS = {
	modifie = "a été modifié dans Studio, mais ce script vient de Lupo : change plutôt le fichier dans Lupo, sinon ce changement sera remplacé.",
	supprime = "a été supprimé dans Studio, mais il vient de Lupo : il sera remis (« Tout renvoyer » ou prochaine synchro complète).",
	ajoute = "a été ajouté dans un dossier du code de Lupo : il sera supprimé à la prochaine synchro complète. Mets-le plutôt dans les fichiers du projet.",
	renomme = "mais il vient de Lupo : renomme plutôt le fichier dans Lupo. « Remettre le code de Lupo » lui redonne son nom.",
}

local function envoyerManuels()
	rapportPrevu = false
	if not actif then
		return
	end
	local liste = listeManuels()
	dernierRapport = liste
	nombreManuels = #liste
	-- Une ligne dans la sortie de Studio par nouveau changement.
	local vus = {}
	for _, m in liste do
		local cle = m.t .. "\0" .. m.p .. "\0" .. (m.n or "")
		vus[cle] = true
		if not avertis[cle] then
			if m.t == "renomme" then
				warn("[Lupo] « " .. m.p .. " » a été renommé « " .. tostring(m.n) .. " » dans Studio, " .. MESSAGES_MANUELS.renomme)
			else
				warn("[Lupo] « " .. m.p .. " » " .. MESSAGES_MANUELS[m.t])
			end
		end
	end
	avertis = vus
	majPanneau()
	local envoi = table.move(liste, 1, math.min(#liste, 50), 1, {})
	poster(ADRESSE_RESULTAT, { session = session, resultats = {}, manuels = envoi, manuelsTotal = #liste })
end

-- Regroupe les changements proches (un Ctrl+Z, un dossier entier) en un seul rapport.
local function changementsManuels()
	if not rapportPrevu then
		rapportPrevu = true
		task.delay(0.6, envoyerManuels)
	end
end

local function marquer(inst: Instance, m: Manuel?)
	local avant = manuels[inst]
	if (avant == nil and m == nil) or (avant and m and avant.t == m.t and avant.n == m.n) then
		return
	end
	manuels[inst] = m
	changementsManuels()
end

local function sourceDe(inst: Instance): string?
	local ok, s = pcall(function()
		return (inst :: any).Source
	end)
	return if ok then s else nil
end

-- État d'un objet géré qui est toujours à sa place : renommé, source modifiée, ou intact (nil).
local function etatDe(inst: Instance): Manuel?
	local chemin = geres[inst]
	if chemin == nil then
		return nil
	end
	local nom = nomsAttendus[inst]
	if nom ~= nil and inst.Name ~= nom then
		return { t = "renomme", p = chemin, n = inst.Name }
	end
	local attendu = sourcesAttendues[inst]
	if attendu ~= nil and sourceDe(inst) ~= attendu then
		return { t = "modifie", p = chemin }
	end
	return nil
end

local function verifier(inst: Instance)
	if geres[inst] ~= nil then
		marquer(inst, etatDe(inst))
	end
end

-- Objet que Lupo vient d'écrire (ou de vérifier) : suivi désormais.
local function suivre(inst: Instance, chemin: string, source: string?, nettoyer: boolean?)
	geres[inst] = chemin
	nomsAttendus[inst] = inst.Name
	nettoyes[inst] = if nettoyer then true else nil
	marquer(inst, nil)
	if not connexionsNom[inst] then
		connexionsNom[inst] = inst:GetPropertyChangedSignal("Name"):Connect(function()
			if not appliquant then
				verifier(inst)
			end
		end)
	end
	if source ~= nil then
		sourcesAttendues[inst] = source
		if not connexionsSource[inst] then
			connexionsSource[inst] = inst:GetPropertyChangedSignal("Source"):Connect(function()
				if not appliquant then
					verifier(inst)
				end
			end)
		end
	end
end

local function oublierUn(i: Instance)
	geres[i] = nil
	sourcesAttendues[i] = nil
	nomsAttendus[i] = nil
	nettoyes[i] = nil
	liens[i] = nil
	if manuels[i] then
		marquer(i, nil)
	end
	local c = connexionsSource[i]
	if c then
		c:Disconnect()
		connexionsSource[i] = nil
	end
	local cn = connexionsNom[i]
	if cn then
		cn:Disconnect()
		connexionsNom[i] = nil
	end
end

-- Synchro complète (« Remettre le code de Lupo ») : redonne leur nom aux objets renommés à la main,
-- sauf si un autre objet porte déjà ce nom à côté (l'objet renommé sera alors traité comme inconnu).
local function remettreNoms()
	for inst, nom in nomsAttendus do
		if inst.Name ~= nom and inst.Parent and not inst.Parent:FindFirstChild(nom) then
			pcall(function()
				inst.Name = nom
			end)
		end
	end
end

-- Lupo retire / remplace cet objet : plus suivi (lui et ses descendants).
local function oublier(inst: Instance)
	oublierUn(inst)
	for _, d in inst:GetDescendants() do
		oublierUn(d)
	end
end

local function oublierTout()
	for _, c in connexionsSource do
		c:Disconnect()
	end
	for _, c in connexionsRacines do
		c:Disconnect()
	end
	for _, c in connexionsNom do
		c:Disconnect()
	end
	table.clear(connexionsSource)
	table.clear(connexionsRacines)
	table.clear(connexionsNom)
	table.clear(geres)
	table.clear(sourcesAttendues)
	table.clear(nomsAttendus)
	table.clear(nettoyes)
	table.clear(liens)
	if next(manuels) then
		table.clear(manuels)
		changementsManuels()
	end
end

-- Un dossier du code : objets retirés / ajoutés à la main.
local function surveillerRacine(racine: Instance)
	table.insert(connexionsRacines, racine.DescendantRemoving:Connect(function(d)
		if appliquant then
			return
		end
		if geres[d] then
			marquer(d, { t = "supprime", p = geres[d] })
		elseif manuels[d] then
			marquer(d, nil) -- un ajout à la main, retiré
		end
	end))
	table.insert(connexionsRacines, racine.DescendantAdded:Connect(function(d)
		if appliquant then
			return
		end
		if geres[d] then
			-- Remis (Ctrl+Z, déplacé puis replacé) : de nouveau là, sa source est-elle intacte ?
			if d:IsDescendantOf(racine) then
				marquer(d, etatDe(d))
			end
		elseif d.Parent and nettoyes[d.Parent] then
			marquer(d, { t = "ajoute", p = d:GetFullName() })
		end
	end))
	table.insert(connexionsRacines, racine.AncestryChanged:Connect(function()
		if appliquant or not geres[racine] then
			return
		end
		marquer(racine, if racine:IsDescendantOf(game) then etatDe(racine) else { t = "supprime", p = geres[racine] })
	end))
end

---------------------------------------------------------------------------
-- Propriétés et attributs au format de Rojo (.meta.json, .model.json, $properties) :
-- valeur explicite { "Vector3": [1, 2, 3] } ou implicite [1, 2, 3] (type deviné d'après la propriété).
---------------------------------------------------------------------------
local function enumDe(actuel: any, v: any): EnumItem
	if typeof(actuel) ~= "EnumItem" then
		error("pas une énumération", 0)
	end
	if type(v) == "string" then
		return (actuel.EnumType :: any)[v]
	end
	for _, item in actuel.EnumType:GetEnumItems() do
		if item.Value == v then
			return item
		end
	end
	error("valeur inconnue : " .. tostring(v), 0)
end

local function couleur(c: any): Color3
	return Color3.new(c[1], c[2], c[3])
end

local function convertirExplicite(typ: string, v: any, actuel: any): any
	if typ == "Vector3" then
		return Vector3.new(v[1], v[2], v[3])
	elseif typ == "Vector2" then
		return Vector2.new(v[1], v[2])
	elseif typ == "Vector3int16" then
		return Vector3int16.new(v[1], v[2], v[3])
	elseif typ == "Vector2int16" then
		return Vector2int16.new(v[1], v[2])
	elseif typ == "Color3" then
		return couleur(v)
	elseif typ == "Color3uint8" then
		return Color3.fromRGB(v[1], v[2], v[3])
	elseif typ == "UDim" then
		return UDim.new(v[1], v[2])
	elseif typ == "UDim2" then
		return UDim2.new(v[1][1], v[1][2], v[2][1], v[2][2])
	elseif typ == "Rect" then
		return Rect.new(v[1][1], v[1][2], v[2][1], v[2][2])
	elseif typ == "NumberRange" then
		return NumberRange.new(v[1], v[2] or v[1])
	elseif typ == "CFrame" or typ == "OptionalCFrame" then
		if type(v) == "table" and #v == 12 then
			return CFrame.new(table.unpack(v))
		end
		local p, o = v.position, v.orientation
		return CFrame.new(p[1], p[2], p[3], o[1][1], o[1][2], o[1][3], o[2][1], o[2][2], o[2][3], o[3][1], o[3][2], o[3][3])
	elseif typ == "Enum" or typ == "EnumItem" then
		return enumDe(actuel, v)
	elseif typ == "String" or typ == "ContentId" or typ == "BinaryString" then
		return tostring(v)
	elseif typ == "Content" then
		return if type(v) == "table" then tostring(v.Uri or v.uri or "") else tostring(v)
	elseif typ == "Bool" then
		return v == true
	elseif typ == "Float32" or typ == "Float64" or typ == "Int32" or typ == "Int64" then
		return tonumber(v)
	elseif typ == "BrickColor" then
		return BrickColor.new(v)
	elseif typ == "NumberSequence" then
		local points = {}
		for _, k in v.keypoints or v do
			table.insert(points, NumberSequenceKeypoint.new(k.time, k.value, k.envelope or 0))
		end
		return NumberSequence.new(points)
	elseif typ == "ColorSequence" then
		local points = {}
		for _, k in v.keypoints or v do
			table.insert(points, ColorSequenceKeypoint.new(k.time, couleur(k.color)))
		end
		return ColorSequence.new(points)
	elseif typ == "Font" then
		return Font.new(v.family, (Enum.FontWeight :: any)[v.weight or "Regular"], (Enum.FontStyle :: any)[v.style or "Normal"])
	elseif typ == "PhysicalProperties" then
		if v == "Default" or v == nil then
			return nil
		end
		return PhysicalProperties.new(v.density, v.friction, v.elasticity, v.frictionWeight or 1, v.elasticityWeight or 1)
	elseif typ == "Ray" then
		return Ray.new(Vector3.new(table.unpack(v.origin)), Vector3.new(table.unpack(v.direction)))
	elseif typ == "Ref" then
		error("pour une propriété Ref, donne un \"id\" à l'objet visé et mets l'attribut Rojo_Target_<Propriété> = cet id", 0)
	elseif typ == "SharedString" then
		error("SharedString : impossible pour ce type d'objet", 0)
	end
	error("type pas pris en charge : " .. typ, 0)
end

-- { "Vector3": … } : une seule clé, qui commence par une majuscule.
local function typeExplicite(v: any): string?
	if type(v) ~= "table" or v[1] ~= nil then
		return nil
	end
	local k = next(v)
	if type(k) == "string" and next(v, k) == nil and string.match(k, "^%u") then
		return k
	end
	return nil
end

local function convertir(v: any, actuel: any): any
	local typ = typeExplicite(v)
	if typ then
		return convertirExplicite(typ, v[typ], actuel)
	end
	local t = typeof(actuel)
	if type(v) == "table" then
		if t == "nil" then
			error("valeur à préciser (ex. { \"Vector3\": [...] })", 0)
		end
		return convertirExplicite(t, v, actuel)
	elseif t == "EnumItem" then
		return enumDe(actuel, v)
	elseif t == "BrickColor" then
		return BrickColor.new(v)
	end
	return v
end

-- Valeurs par défaut : lues sur une instance neuve de la même classe (gardée en cache, jamais placée).
local modelesDefaut: { [string]: Instance | false } = {}

local function valeurParDefaut(inst: Instance, nom: string): any
	local modele = modelesDefaut[inst.ClassName]
	if modele == nil then
		local ok, neuf = pcall(Instance.new, inst.ClassName :: any)
		modele = if ok then neuf else false
		modelesDefaut[inst.ClassName] = modele
	end
	if not modele then
		error("valeur par défaut inconnue (objet impossible à créer, ex. un service) : remets-la à la main", 0)
	end
	return (modele :: any)[nom]
end

-- Ce que Lupo a posé sur un objet, gardé dans un attribut (survit à la fermeture de Studio / de Lupo) :
-- une propriété ou un attribut qui disparaît du projet est remis à sa valeur par défaut.
local SUIVI_PROPRIETES = "LupoProprietes"
local SUIVI_ATTRIBUTS = "LupoAttributs"
local CIBLE = "^Rojo_Target_(.+)$"

local function listeSuivie(inst: Instance, attribut: string): { string }
	local v = inst:GetAttribute(attribut)
	return if type(v) == "string" and v ~= "" then string.split(v, ",") else {}
end

local function ecrireSuivi(inst: Instance, attribut: string, noms: { [string]: boolean })
	local liste = {}
	for nom in noms do
		table.insert(liste, nom)
	end
	table.sort(liste)
	local texte = if #liste > 0 then table.concat(liste, ",") else nil
	if inst:GetAttribute(attribut) ~= texte then
		inst:SetAttribute(attribut, texte)
	end
end

-- Pose les propriétés (pr) et attributs (at), remet à leur valeur par défaut ceux qui ont disparu depuis le
-- dernier envoi, et note les propriétés « Ref » (Rojo_Target_<Propriété>) à relier en fin de synchro.
-- Vrai si quelque chose a changé.
local function appliquerProprietes(inst: Instance, spec: any, stats: Stats): boolean
	local change = false
	local pr = (spec.pr or {}) :: { [string]: any }
	local at = (spec.at or {}) :: { [string]: any }

	-- Propriétés voulues : celles du projet + celles visées par un Rojo_Target_.
	local voulues: { [string]: boolean } = {}
	for nom in pr do
		voulues[nom] = true
	end
	local cibles: { [string]: string } = {}
	for nom, v in at do
		local prop = string.match(nom, CIBLE)
		if prop then
			cibles[prop] = tostring(v)
			voulues[prop] = true
		end
	end
	liens[inst] = if next(cibles) then cibles else nil

	-- Propriétés retirées du projet → valeur par défaut.
	local suivies: { [string]: boolean } = {}
	for _, nom in listeSuivie(inst, SUIVI_PROPRIETES) do
		if voulues[nom] then
			continue
		end
		local ok, err = pcall(function()
			if nom == "Tags" then
				for _, t in CollectionService:GetTags(inst) do
					CollectionService:RemoveTag(inst, t)
					change = true
				end
				return
			end
			local defaut = valeurParDefaut(inst, nom)
			if (inst :: any)[nom] ~= defaut then
				(inst :: any)[nom] = defaut
				change = true
			end
		end)
		if not ok then
			avertir(stats, inst:GetFullName() .. "." .. nom .. " (retirée du projet) : " .. tostring(err))
		end
	end
	for nom in voulues do
		suivies[nom] = true
	end

	for nom, v in pr do
		local ok, err = pcall(function()
			if nom == "Tags" then
				local voulus = {}
				for _, t in v do
					voulus[t] = true
				end
				for _, t in CollectionService:GetTags(inst) do
					if not voulus[t] then
						CollectionService:RemoveTag(inst, t)
						change = true
					end
				end
				for t in voulus do
					if not CollectionService:HasTag(inst, t) then
						CollectionService:AddTag(inst, t)
						change = true
					end
				end
				return
			end
			local actuel = (inst :: any)[nom]
			local valeur = convertir(v, actuel)
			if actuel ~= valeur then
				(inst :: any)[nom] = valeur
				change = true
			end
		end)
		if not ok then
			avertir(stats, inst:GetFullName() .. "." .. tostring(nom) .. " : " .. tostring(err))
		end
	end
	local attributs: { [string]: boolean } = {}
	for nom, v in at do
		if string.match(nom, CIBLE) then
			continue -- consigne pour Lupo, pas un vrai attribut
		end
		attributs[nom] = true
		local ok, err = pcall(function()
			local valeur = if typeExplicite(v) then convertir(v, nil) else v
			if inst:GetAttribute(nom) ~= valeur then
				inst:SetAttribute(nom, valeur)
				change = true
			end
		end)
		if not ok then
			avertir(stats, inst:GetFullName() .. " @" .. tostring(nom) .. " : " .. tostring(err))
		end
	end
	-- Attributs retirés du projet → supprimés.
	for _, nom in listeSuivie(inst, SUIVI_ATTRIBUTS) do
		if not attributs[nom] and inst:GetAttribute(nom) ~= nil then
			inst:SetAttribute(nom, nil)
			change = true
		end
	end
	ecrireSuivi(inst, SUIVI_PROPRIETES, suivies)
	ecrireSuivi(inst, SUIVI_ATTRIBUTS, attributs)
	return change
end

-- Relie les propriétés « Ref » notées (Rojo_Target_<Propriété>) à l'objet du code qui porte ce Rojo_Id.
-- Fait après chaque synchro : la cible peut être créée après l'objet qui la vise, ou recréée plus tard.
local function relierLiens(stats: Stats)
	if not next(liens) then
		return
	end
	local parId: { [string]: Instance } = {}
	for inst in geres do
		local id = inst:GetAttribute("Rojo_Id")
		if type(id) == "string" and inst:IsDescendantOf(game) then
			parId[id] = inst
		end
	end
	for inst, cibles in liens do
		if not inst:IsDescendantOf(game) then
			continue
		end
		for prop, id in cibles do
			local cible = parId[id]
			if not cible then
				avertir(stats, inst:GetFullName() .. "." .. prop .. " : aucun objet du code n'a le Rojo_Id « " .. id .. " »")
				continue
			end
			local ok, err = pcall(function()
				if (inst :: any)[prop] ~= cible then
					(inst :: any)[prop] = cible
				end
			end)
			if not ok then
				avertir(stats, inst:GetFullName() .. "." .. prop .. " : " .. tostring(err))
			end
		end
	end
end

---------------------------------------------------------------------------
-- Modèles .rbxm / .rbxmx : demandés à Lupo par leur empreinte (base64 → buffer → SerializationService).
---------------------------------------------------------------------------
local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local valeursB64: { [number]: number } = {}
for i = 1, 64 do
	valeursB64[string.byte(B64, i)] = i - 1
end

local function depuisBase64(texte: string): buffer
	texte = string.gsub(texte, "[^%w%+/]", "")
	local n = #texte
	local taille = math.floor(n * 3 / 4)
	local sortie = buffer.create(taille)
	local j = 0
	for i = 1, n, 4 do
		local a, b, c, d = string.byte(texte, i, i + 3)
		local v = bit32.bor(
			bit32.lshift(valeursB64[a] or 0, 18),
			bit32.lshift(valeursB64[b] or 0, 12),
			bit32.lshift(valeursB64[c] or 0, 6),
			valeursB64[d] or 0
		)
		for decalage = 16, 0, -8 do
			if j < taille then
				buffer.writeu8(sortie, j, bit32.band(bit32.rshift(v, decalage), 255))
				j += 1
			end
		end
	end
	return sortie
end

local function chargerModele(h: string): ({ Instance }?, string?)
	local donnees, probleme = appeler(ADRESSE_MODELE, HttpService:JSONEncode({ h = h }))
	if probleme or not donnees then
		local detail = if donnees and donnees.erreur then donnees.erreur elseif probleme == "refus" then refusStudio else probleme
		return nil, "modèle pas reçu de Lupo (" .. tostring(detail) .. ")"
	end
	local okD, instances = pcall(function()
		return game:GetService("SerializationService"):DeserializeInstancesAsync(depuisBase64(donnees.b64))
	end)
	if not okD then
		return nil, "modèle illisible : " .. tostring(instances)
	end
	if type(instances) ~= "table" or #instances == 0 then
		return nil, "le modèle est vide"
	end
	return instances, nil
end

local function service(nom: string, classe: string): Instance?
	local ok, s = pcall(function()
		return game:GetService(classe :: any)
	end)
	if ok and s then
		return s
	end
	return game:FindFirstChild(nom)
end

-- L'enfant de ce nom, de préférence de la bonne classe.
local function trouver(parent: Instance, nom: string, classe: string, deja: { [Instance]: boolean }?): Instance?
	local premier: Instance? = nil
	for _, e in parent:GetChildren() do
		if e.Name == nom and not (deja and deja[e]) then
			if e.ClassName == classe then
				return e
			end
			premier = premier or e
		end
	end
	return premier
end

local function ecrireSource(inst: Instance, source: string, stats: Stats): boolean
	local scriptInst = inst :: any
	if scriptInst.Source == source then
		return false
	end
	local ok = pcall(function()
		scriptInst.Source = source
	end)
	if not ok then
		-- Script ouvert dans l'éditeur (édition collaborative) : passer par l'éditeur.
		local ok2, err = pcall(function()
			ScriptEditorService:UpdateSourceAsync(inst :: any, function()
				return source
			end)
		end)
		if not ok2 then
			noter(stats, inst:GetFullName() .. " : " .. tostring(err))
			return false
		end
	end
	return true
end

-- Texte d'une StringValue (.txt) ou entrées d'une LocalizationTable (.csv, en JSON). Vrai si changé.
local function ecrireValeur(inst: Instance, valeur: string, stats: Stats): boolean
	if inst:IsA("StringValue") then
		if inst.Value ~= valeur then
			inst.Value = valeur
			return true
		end
	elseif inst:IsA("LocalizationTable") then
		local ok, r = pcall(function()
			local entrees = HttpService:JSONDecode(valeur)
			if HttpService:JSONEncode(inst:GetEntries()) == HttpService:JSONEncode(entrees) then
				return false
			end
			inst:SetEntries(entrees)
			return true
		end)
		if not ok then
			avertir(stats, inst:GetFullName() .. " (traductions) : " .. tostring(r))
			return false
		end
		return r
	end
	return false
end

-- Modèle .rbxm / .rbxmx : remplacé en entier quand le fichier change (empreinte gardée dans l'attribut LupoModele).
local function assurerModele(parent: Instance, nom: string, h: string, stats: Stats, deja: { [Instance]: boolean }?): Instance?
	local inst = trouver(parent, nom, "*", deja)
	if inst and inst:GetAttribute("LupoModele") == h then
		return inst
	end
	local instances, err = chargerModele(h)
	if not instances then
		noter(stats, parent:GetFullName() .. "." .. nom .. " : " .. tostring(err))
		return inst
	end
	local neuf: Instance
	if #instances == 1 then
		neuf = instances[1]
	else
		neuf = Instance.new("Folder") -- plusieurs objets au premier niveau du fichier
		for _, i in instances do
			i.Parent = neuf
		end
	end
	neuf.Name = nom
	neuf:SetAttribute("LupoModele", h)
	neuf.Parent = parent
	if inst then
		oublier(inst)
		inst:Destroy()
		stats.modifies += 1
	else
		stats.crees += 1
	end
	return neuf
end

-- Instance neuve de cette classe ; avec `base` (propriétés SharedString), créée à partir du petit modèle fourni par Lupo.
local function creer(classe: string, base: string?, stats: Stats, quoi: string): Instance?
	if base then
		local instances, err = chargerModele(base)
		if not instances then
			noter(stats, quoi .. " : " .. tostring(err))
			return nil
		end
		local neuf = instances[1]
		if neuf.ClassName ~= classe then
			noter(stats, quoi .. " : le modèle de base est un " .. neuf.ClassName .. ", pas un " .. classe)
			return nil
		end
		neuf:SetAttribute("LupoBase", base)
		return neuf
	end
	local ok, neuf = pcall(Instance.new, classe :: any)
	if not ok then
		noter(stats, "Impossible de créer " .. classe .. " « " .. quoi .. " »")
		return nil
	end
	return neuf
end

-- Crée ou corrige une instance sous `parent` d'après `spec` (c = classe, s = source, v = valeur, m = modèle,
-- b = modèle de base pour les SharedString, pr = propriétés, at = attributs).
local function assurer(parent: Instance, nom: string, spec: any, stats: Stats, deja: { [Instance]: boolean }?): Instance?
	if spec.m then
		return assurerModele(parent, nom, spec.m, stats, deja)
	end
	local classe, source, valeur = spec.c, spec.s, spec.v
	local inst = trouver(parent, nom, classe, deja)
	local compte = false
	if inst and (inst.ClassName ~= classe or inst:GetAttribute("LupoBase") ~= spec.b) then
		-- Changement de type (ex. module → script serveur) ou de propriétés SharedString :
		-- nouvelle instance, mêmes enfants.
		local neuf = creer(classe, spec.b, stats, parent:GetFullName() .. "." .. nom)
		if not neuf then
			return nil
		end
		neuf.Name = nom
		for _, e in inst:GetChildren() do
			e.Parent = neuf
		end
		if source then
			(neuf :: any).Source = source
		end
		neuf.Parent = parent
		oublierUn(inst)
		inst:Destroy()
		inst = neuf
		stats.modifies += 1
		compte = true
	elseif not inst then
		local neuf = creer(classe, spec.b, stats, parent:GetFullName() .. "." .. nom)
		if not neuf then
			return nil
		end
		neuf.Name = nom
		if source then
			(neuf :: any).Source = source
		end
		if valeur then
			ecrireValeur(neuf, valeur, stats)
		end
		appliquerProprietes(neuf, spec, stats)
		neuf.Parent = parent
		stats.crees += 1
		return neuf
	elseif source and inst:IsA("LuaSourceContainer") then
		if ecrireSource(inst, source, stats) then
			stats.modifies += 1
			compte = true
		end
	end
	local change = false
	if valeur and inst and ecrireValeur(inst, valeur, stats) then
		change = true
	end
	if inst and appliquerProprietes(inst, spec, stats) then
		change = true
	end
	if change and not compte then
		stats.modifies += 1
	end
	return inst
end

-- Synchro complète : un nœud de l'arbre (n = nom, c = classe, s = source, v = valeur, m = modèle, pr / at =
-- propriétés / attributs, e = enfants, x = supprimer les inconnus).
local function appliquerNoeud(noeud: any, parent: Instance?, stats: Stats, deja: { [Instance]: boolean }?, cheminParent: string?): Instance?
	local inst: Instance?
	if parent == nil then
		inst = service(noeud.n, noeud.c)
		if not inst then
			noter(stats, "Service introuvable : " .. tostring(noeud.n))
			return nil
		end
		appliquerProprietes(inst, noeud, stats)
	else
		inst = assurer(parent, noeud.n, noeud, stats, deja)
	end
	if not inst then
		return nil
	end
	local chemin = if cheminParent then cheminParent .. "." .. noeud.n else noeud.n
	suivre(inst, chemin, noeud.s, noeud.x)
	if noeud.m then
		return inst -- le contenu d'un modèle n'est pas suivi objet par objet
	end
	local gardes: { [Instance]: boolean } = {}
	for _, enfant in (noeud.e or {}) :: { any } do
		local ok, resultat = pcall(appliquerNoeud, enfant, inst, stats, gardes, chemin)
		if not ok then
			noter(stats, tostring(enfant.n) .. " : " .. tostring(resultat))
		elseif resultat then
			gardes[resultat] = true
		end
	end
	if noeud.x then
		for _, e in inst:GetChildren() do
			if not gardes[e] then
				local ok = pcall(function()
					e:Destroy()
				end)
				if ok then
					stats.supprimes += 1
				end
			end
		end
	end
	return inst
end

-- Instance au bout d'un chemin (le premier élément est un service).
local function resoudre(chemin: { string }, jusqua: number): Instance?
	local inst = service(chemin[1], chemin[1])
	for i = 2, jusqua do
		if not inst then
			return nil
		end
		inst = inst:FindFirstChild(chemin[i])
	end
	return inst
end

local function appliquerOps(ops: { any }, stats: Stats)
	for _, op in ops do
		local chemin = op.p :: { string }
		local ok, err = pcall(function()
			if op.o == "supprimer" then
				local inst = resoudre(chemin, #chemin)
				if inst and #chemin > 1 then
					oublier(inst)
					inst:Destroy()
					stats.supprimes += 1
				end
			elseif op.o == "ecrire" then
				local inst: Instance?
				if #chemin == 1 then
					-- Un service : seulement ses propriétés ($properties du projet).
					inst = service(chemin[1], op.c or chemin[1])
					if not inst then
						error("service introuvable")
					end
					appliquerProprietes(inst, op, stats)
				else
					local parent = resoudre(chemin, #chemin - 1)
					if not parent then
						error("dossier parent introuvable")
					end
					inst = assurer(parent, chemin[#chemin], op, stats)
				end
				if inst then
					suivre(inst, table.concat(chemin, "."), op.s, op.x)
				end
			end
		end)
		if not ok then
			noter(stats, table.concat(chemin, ".") .. " : " .. tostring(err))
		end
	end
end

-- Dossiers du code (r = true) : chemin + nœud, pour la vérification et la marque du projet.
local function racinesDuCode(noeuds: { any }, chemin: { string }, liste: { any })
	for _, noeud in noeuds do
		local c = table.clone(chemin)
		table.insert(c, noeud.n)
		if noeud.r then
			table.insert(liste, { chemin = c, noeud = noeud })
		else
			racinesDuCode(noeud.e or {}, c, liste)
		end
	end
	return liste
end

local function contientDuCode(inst: Instance): boolean
	if inst:IsA("LuaSourceContainer") then
		return true
	end
	for _, d in inst:GetDescendants() do
		if d:IsA("LuaSourceContainer") then
			return true
		end
	end
	return false
end

-- Protection : ne jamais écraser le code d'un AUTRE projet. Chaque dossier du code porte la marque
-- `LupoProjet` (identifiant du projet). Dossier marqué par un autre projet, ou dossier non marqué qui
-- contient déjà des scripts (ancienne synchro Rojo, code écrit à la main) → refus, sauf confirmation.
local function chercherConflit(racines: { any }, projet: any): any
	for _, r in racines do
		local inst = resoudre(r.chemin, #r.chemin)
		if inst then
			local marque = inst:GetAttribute("LupoProjet")
			if marque ~= nil and marque ~= projet.id then
				return { nom = tostring(inst:GetAttribute("LupoNom") or "un autre projet"), dossier = inst:GetFullName() }
			elseif marque == nil and #r.chemin > 1 and contientDuCode(inst) then
				return { dossier = inst:GetFullName() }
			end
		end
	end
	return nil
end

local function synchroniser(commande: any): any
	local stats: Stats = { crees = 0, modifies = 0, supprimes = 0, erreurs = {}, avertissements = {} }
	local racines = {}
	if commande.complet then
		racines = racinesDuCode(commande.racines or {}, {}, {})
		if commande.projet and not commande.forcer then
			local conflit = chercherConflit(racines, commande.projet)
			if conflit then
				return { id = commande.id, ok = false, conflit = conflit, crees = 0, modifies = 0, supprimes = 0, erreurs = {} }
			end
		end
	end
	arreterRafale("synchro du code pendant la rafale") -- sinon la synchro serait annulée avec elle
	local enregistrement = ChangeHistoryService:TryBeginRecording("Lupo : synchro du code")
	appliquant = true
	local okA, errA = pcall(function()
		if commande.complet then
			remettreNoms() -- objets renommés à la main : retrouvés sous leur nom
			oublierTout() -- tout est revérifié : la surveillance repart de zéro
			for _, racine in (commande.racines or {}) :: { any } do
				local ok, err = pcall(appliquerNoeud, racine, nil, stats, nil, nil)
				if not ok then
					noter(stats, tostring(racine.n) .. " : " .. tostring(err))
				end
			end
			for _, r in racines do
				local inst = resoudre(r.chemin, #r.chemin)
				if inst then
					-- Marque du projet sur ses dossiers du code (gardée dans la place).
					if commande.projet then
						inst:SetAttribute("LupoProjet", commande.projet.id)
						inst:SetAttribute("LupoNom", commande.projet.nom)
					end
					surveillerRacine(inst)
				end
			end
		else
			appliquerOps(commande.ops or {}, stats)
		end
		relierLiens(stats)
	end)
	appliquant = false
	if not okA then
		noter(stats, tostring(errA))
	end
	if enregistrement then
		ChangeHistoryService:FinishRecording(enregistrement, Enum.FinishRecordingOperation.Commit)
	end
	return {
		id = commande.id,
		ok = #stats.erreurs == 0,
		crees = stats.crees,
		modifies = stats.modifies,
		supprimes = stats.supprimes,
		erreurs = stats.erreurs,
		avertissements = stats.avertissements,
	}
end

---------------------------------------------------------------------------
-- Arbre du jeu (outil studio_arbre) : une ligne par objet, indentée. Les grandes séries d'objets
-- identiques (même nom, même classe) sont résumées en une ligne « ×N ».
---------------------------------------------------------------------------
local SERVICES_ARBRE = {
	"Workspace", "Lighting", "ReplicatedFirst", "ReplicatedStorage", "ServerScriptService", "ServerStorage",
	"StarterGui", "StarterPack", "StarterPlayer", "Teams", "SoundService", "MaterialService",
}

local function nombre(x: number): string
	local r = math.floor(x * 10 + 0.5) / 10
	return if r == math.floor(r) then tostring(math.floor(r)) else tostring(r)
end

local function vecteur(v: Vector3): string
	return nombre(v.X) .. ", " .. nombre(v.Y) .. ", " .. nombre(v.Z)
end

-- Quelques propriétés utiles selon la classe (option details).
local function proprietes(inst: Instance): string
	local p = {}
	if inst:IsA("BasePart") then
		table.insert(p, "pos " .. vecteur(inst.Position))
		table.insert(p, "taille " .. vecteur(inst.Size))
		if inst.Anchored then
			table.insert(p, "ancrée")
		end
		if inst.Transparency > 0 then
			table.insert(p, "transp " .. nombre(inst.Transparency))
		end
		if not inst.CanCollide then
			table.insert(p, "traversable")
		end
	elseif inst:IsA("Model") then
		local ok, pivot = pcall(function()
			return inst:GetPivot()
		end)
		if ok then
			table.insert(p, "pivot " .. vecteur(pivot.Position))
		end
		if inst.PrimaryPart then
			table.insert(p, "PrimaryPart " .. inst.PrimaryPart.Name)
		end
	elseif inst:IsA("LuaSourceContainer") then
		local ok, source = pcall(function()
			return (inst :: any).Source
		end)
		if ok then
			local _, n = string.gsub(source, "\n", "")
			table.insert(p, (n + 1) .. " lignes")
		end
		if inst:IsA("BaseScript") and not inst.Enabled then
			table.insert(p, "désactivé")
		end
	elseif inst:IsA("ValueBase") then
		table.insert(p, "= " .. decrireValeur((inst :: any).Value, 1))
	elseif inst:IsA("GuiObject") then
		if not inst.Visible then
			table.insert(p, "caché")
		end
	elseif inst:IsA("LayerCollector") then
		if not inst.Enabled then
			table.insert(p, "désactivé")
		end
	elseif inst:IsA("Sound") then
		table.insert(p, inst.SoundId)
	end
	local n = 0
	for nom, valeur in inst:GetAttributes() do
		n += 1
		if n > 6 then
			table.insert(p, "…")
			break
		end
		table.insert(p, "@" .. nom .. "=" .. decrireValeur(valeur, 1))
	end
	return if #p > 0 then " — " .. table.concat(p, ", ") else ""
end

local function arbre(commande: any): any
	local maxObjets = math.clamp(tonumber(commande.max) or 300, 10, 3000)
	local profondeurMax = math.clamp(tonumber(commande.profondeur) or 2, 0, 12)
	local details = commande.details == true
	local lignes: { string } = {}
	local compte, coupe = 0, false

	local function parcourir(inst: Instance, niveau: number)
		if compte >= maxObjets then
			coupe = true
			return
		end
		compte += 1
		local okE, enfants = pcall(function()
			return inst:GetChildren()
		end)
		if not okE then
			enfants = {}
		end
		local ligne = string.rep("  ", niveau) .. inst.Name .. " [" .. inst.ClassName .. "]"
		if details then
			ligne ..= proprietes(inst)
		end
		if #enfants > 0 and niveau >= profondeurMax then
			ligne ..= " (+" .. #enfants .. " enfants)"
		end
		table.insert(lignes, ligne)
		if niveau >= profondeurMax then
			return
		end
		-- Séries : au moins 5 enfants de même nom et même classe → une seule ligne.
		local series: { [string]: number } = {}
		if #enfants > 12 then
			for _, e in enfants do
				local cle = e.Name .. "\0" .. e.ClassName
				series[cle] = (series[cle] or 0) + 1
			end
		end
		local resumees: { [string]: boolean } = {}
		for _, e in enfants do
			local cle = e.Name .. "\0" .. e.ClassName
			if (series[cle] or 0) >= 5 then
				if not resumees[cle] then
					resumees[cle] = true
					compte += 1
					table.insert(lignes, string.rep("  ", niveau + 1) .. e.Name .. " [" .. e.ClassName .. "] ×" .. series[cle])
				end
			else
				parcourir(e, niveau + 1)
			end
			if compte >= maxObjets then
				coupe = true
				break
			end
		end
	end

	if type(commande.chemin) == "string" and commande.chemin ~= "" then
		local inst, err = chercherCible(commande.chemin)
		if not inst then
			return { id = commande.id, ok = false, erreurs = { err } }
		end
		parcourir(inst, 0)
	else
		for _, nom in SERVICES_ARBRE do
			local s = game:FindFirstChild(nom)
			if not s then
				local ok, x = pcall(function()
					return game:FindService(nom)
				end)
				s = if ok then x else nil
			end
			if s then
				parcourir(s, 0)
			end
		end
	end
	return { id = commande.id, ok = true, lignes = lignes, coupe = coupe, objets = compte }
end

---------------------------------------------------------------------------
-- Code de l'agent (outil studio_code), exécuté dans la place d'édition. Annulable avec Ctrl+Z.
-- Commande longue : le résultat part à part (rendre), la boucle de Lupo continue pendant ce temps.
---------------------------------------------------------------------------
local function executerCode(commande: any, rendre: (any) -> ())
	local sortie: { string } = {}
	local fn, errSyntaxe = compilerCode(tostring(commande.code or ""), sortie)
	if not fn then
		return rendre({ ok = false, erreurs = { errSyntaxe } })
	end
	-- Une rafale avec code en cours serait annulée avec ces changements : elle s'arrête d'abord.
	arreterRafale("code de l'agent exécuté pendant la rafale")

	local enregistrement = ChangeHistoryService:TryBeginRecording("Lupo : code de l'agent")
	local debut = os.clock()
	local fini, ok, valeurs = false, false, nil :: any
	local fil = task.spawn(function()
		local r = table.pack(xpcall(fn, pileSansPlugin))
		ok, valeurs, fini = r[1], r, true
	end)
	local limite = debut + math.clamp(tonumber(commande.delai) or 30, 1, 300)
	while not fini and os.clock() < limite do
		task.wait(0.05)
	end
	if not fini then
		pcall(task.cancel, fil)
	end
	if enregistrement then
		ChangeHistoryService:FinishRecording(enregistrement, Enum.FinishRecordingOperation.Commit)
	end
	local retour: { string } = {}
	local erreur: string? = nil
	if not fini then
		erreur = "Temps écoulé : le code tournait encore au bout de " .. nombre(limite - debut) .. " s (arrêté)."
	elseif not ok then
		erreur = tostring(valeurs[2])
	else
		for i = 2, valeurs.n do
			table.insert(retour, decrireValeur(valeurs[i], 1))
		end
	end
	rendre({ ok = erreur == nil, erreur = erreur, sortie = sortie, retour = retour, duree = os.clock() - debut })
end

---------------------------------------------------------------------------
-- Playtest (outil studio_playtest) : Studio lance une partie de test avec des « arguments » que la
-- copie serveur du plugin lit (voir testServeur en haut). ExecutePlayModeAsync rend le verdict.
---------------------------------------------------------------------------
-- Test en cours (jeton), oublié à son verdict OU à sa limite de temps : un test qui ne rend jamais
-- de verdict (copie de test sans plugin Lupo à jour, partie qui ne démarre pas) ne bloque plus les
-- suivants jusqu'au redémarrage de Studio.
local testEnCours: any = nil

local function playtest(commande: any, rendre: (any) -> ())
	if testEnCours then
		return rendre({ ok = false, erreurs = { "Un playtest de Lupo est déjà en cours dans ce Studio." } })
	end
	local StudioTestService = game:GetService("StudioTestService")
	local duree = math.clamp(tonumber(commande.duree) or 5, 1, 300)
	local attente = math.clamp(tonumber(commande.attente) or 1, 0, 30)
	local joueurs = math.clamp(math.floor(tonumber(commande.joueurs) or 1), 1, 8)
	local args = {
		lupo = commande.blocage ~= true, -- blocage : tests de Lupo seulement (copie de test muette)
		test = commande.test,
		duree = duree,
		attente = attente,
		debut = os.time() - 1,
		zero = maintenant(),
		joueurs = joueurs,
		scenario = if type(commande.scenario) == "table" then commande.scenario else nil,
		audit = commande.audit == true,
	}
	-- Le test de l'agent : un ModuleScript temporaire qui renvoie function(lupo) … end
	-- (même numéro de ligne que le code de l'agent). Retiré de la place à la fin du test.
	-- Le code d'un scénario (étapes code / verifier / attendre_que) : un module dans ReplicatedStorage,
	-- pour que le serveur ET les clients de la partie puissent le lire.
	local modules: { ModuleScript } = {}
	if type(commande.code) == "string" and commande.code ~= "" then
		local m = Instance.new("ModuleScript")
		m.Name = "LupoTest_" .. tostring(commande.test)
		m.Source = "return function(lupo) " .. commande.code .. "\nend\n"
		m.Parent = game:GetService("ServerStorage")
		table.insert(modules, m)
		args.module = m.Name
	end
	if type(commande.codeScenario) == "string" and commande.codeScenario ~= "" then
		local m = Instance.new("ModuleScript")
		m.Name = "LupoScenario_" .. tostring(commande.test)
		m.Source = commande.codeScenario
		m.Parent = game:GetService("ReplicatedStorage")
		table.insert(modules, m)
		args.moduleScenario = m.Name
	end
	local function retirerModules()
		for _, m in modules do
			pcall(function()
				m:Destroy()
			end)
		end
		modules = {}
	end
	-- Appareil simulé (simulateur d'appareils de Studio) : remis comme avant à la fin du test.
	local simulateur: any, avant: any = nil, nil
	if type(commande.appareil) == "string" and commande.appareil ~= "" then
		local sds = game:GetService("StudioDeviceSimulatorService") :: any
		local ok, err = pcall(function()
			local liste = sds:GetDeviceListAsync()
			if not table.find(liste, commande.appareil) then
				error("Appareil inconnu « " .. commande.appareil .. " ». Appareils de Studio : " .. table.concat(liste, ", "), 0)
			end
			avant = { id = sds:GetDeviceAsync() }
			pcall(function()
				avant.orientation = sds:GetOrientationAsync()
			end)
			pcall(function()
				avant.echelle = sds:GetScalingModeAsync()
			end)
			simulateur = sds
			sds:SetDeviceAsync(commande.appareil)
			-- Taille réelle de l'écran de l'appareil (sinon Studio le réduit à la fenêtre).
			pcall(function()
				sds:SetScalingModeAsync(Enum.DeviceSimulatorScalingMode.ActualResolution)
			end)
			pcall(function()
				sds:SetOrientationAsync(if commande.orientation == "portrait" then Enum.ScreenOrientation.Portrait else Enum.ScreenOrientation.LandscapeLeft)
			end)
		end)
		if not ok then
			retirerModules()
			if simulateur and avant then
				pcall(function()
					simulateur:SetDeviceAsync(avant.id)
				end)
			end
			return rendre({ ok = false, erreurs = { tostring(err) } })
		end
	end
	local function remettreAppareil()
		if not simulateur or not avant then
			return
		end
		local sds = simulateur
		simulateur = nil
		pcall(function()
			if avant.echelle then
				sds:SetScalingModeAsync(avant.echelle)
			end
		end)
		pcall(function()
			sds:SetDeviceAsync(avant.id)
		end)
		if avant.id ~= "default" and avant.orientation then
			pcall(function()
				sds:SetOrientationAsync(avant.orientation)
			end)
		end
	end
	local jeton = {}
	testEnCours = jeton
	local rendu = false
	local function finir(resultat: any)
		if rendu then
			return
		end
		rendu = true
		if testEnCours == jeton then
			testEnCours = nil
		end
		retirerModules()
		remettreAppareil()
		rendre(resultat)
	end
	-- Limite : démarrage de la partie (jusqu'à ~1 min sur un gros jeu ; plus long avec plusieurs
	-- fenêtres de joueurs) + attente + durée du test.
	-- Lupo abandonne lui-même 15 s plus tard (outilsStudio.ts) : ce message arrive avant.
	local limite = duree + attente + 75 + (if joueurs > 1 then 45 else 0)
	task.delay(limite, function()
		finir({
			ok = false,
			erreurs = {
				"Le test n'a rendu aucun verdict en " .. limite .. " s (la partie n'a pas démarré, ou le plugin Lupo n'a pas répondu dans la copie de test). Si une partie tourne encore dans Studio, demande à l'utilisateur de cliquer sur Stop, puis relance le test.",
			},
		})
	end)
	local ok, r = pcall(function()
		if commande.mode == "serveur" then
			return StudioTestService:ExecuteRunModeAsync(args)
		elseif joueurs > 1 then
			return (StudioTestService :: any):ExecuteMultiplayerTestAsync(joueurs, args)
		end
		return StudioTestService:ExecutePlayModeAsync(args)
	end)
	if not ok then
		if string.find(tostring(r), "still in progress", 1, true) then
			return finir({ ok = false, erreurs = { "Une partie est encore lancée dans Studio (test précédent bloqué, ou Play de l'utilisateur) : demande à l'utilisateur de cliquer sur Stop, puis relance le test." } })
		end
		return finir({ ok = false, erreurs = { "Studio n'a pas pu lancer le test : " .. tostring(r) } })
	end
	if type(r) ~= "table" then
		return finir({ ok = false, erreurs = { "Le test s'est arrêté sans verdict (bouton Stop, ou une partie était déjà lancée)." } })
	end
	finir({ ok = true, test = r })
end

---------------------------------------------------------------------------
-- Vérification de la map (outil studio_verifier_map) : faces superposées qui scintillent
-- (« z-fighting »), pièces qui flottent tout près d'une autre sans la toucher, articulations
-- cassées et pièces libres que la physique fera tomber. Ne modifie rien dans la place (seulement
-- la sélection si demandé). Commande longue : rend la main à Studio régulièrement.
---------------------------------------------------------------------------
local VECTEURS_FACES: { { n: Vector3, id: Enum.NormalId } } = {
	{ n = Vector3.new(1, 0, 0), id = Enum.NormalId.Right },
	{ n = Vector3.new(-1, 0, 0), id = Enum.NormalId.Left },
	{ n = Vector3.new(0, 1, 0), id = Enum.NormalId.Top },
	{ n = Vector3.new(0, -1, 0), id = Enum.NormalId.Bottom },
	{ n = Vector3.new(0, 0, 1), id = Enum.NormalId.Back },
	{ n = Vector3.new(0, 0, -1), id = Enum.NormalId.Front },
}

-- Contraintes qui ont besoin de deux attachements / qui font bouger deux pièces l'une par rapport à l'autre.
local CONTRAINTES_DEUX = {
	RopeConstraint = true, RodConstraint = true, SpringConstraint = true, HingeConstraint = true,
	BallSocketConstraint = true, PrismaticConstraint = true, CylindricalConstraint = true,
	UniversalConstraint = true, PlaneConstraint = true, SlidingBallConstraint = true,
	TorsionSpringConstraint = true, LineForce = true, RigidConstraint = true,
}
-- Souvent posées en décor entre deux pièces fixes (corde, ressort visibles) : pas signalées si tout est ancré.
local CONTRAINTES_DECOR = { RopeConstraint = true, RodConstraint = true, SpringConstraint = true, RigidConstraint = true }
-- Contraintes qui poussent / tournent une pièce (sans effet sur une pièce ancrée).
local CONTRAINTES_MOTEUR = {
	LinearVelocity = true, AngularVelocity = true, VectorForce = true, Torque = true,
	AlignPosition = true, AlignOrientation = true, LineForce = true,
}

local function arrondi(x: number, pas: number?): number
	local p = pas or 0.1
	return math.round(x / p) * p
end

local function posTexte(v: Vector3): { number }
	return { arrondi(v.X), arrondi(v.Y), arrondi(v.Z) }
end

-- Aire d'un polygone 2D { {u, v}, … } (positive si dans le sens inverse des aiguilles d'une montre).
local function airePoly(p: { { number } }): number
	local a = 0
	local n = #p
	for i = 1, n do
		local q, r = p[i], p[i % n + 1]
		a += q[1] * r[2] - r[1] * q[2]
	end
	return a / 2
end

-- Intersection de deux polygones convexes (Sutherland-Hodgman ; `clip` dans le sens direct).
local function couperPoly(sujet: { { number } }, clip: { { number } }): { { number } }
	local sortie = sujet
	local n = #clip
	for i = 1, n do
		if #sortie == 0 then
			break
		end
		local a, b = clip[i], clip[i % n + 1]
		local ex, ey = b[1] - a[1], b[2] - a[2]
		local function dedans(p: { number }): number
			return ex * (p[2] - a[2]) - ey * (p[1] - a[1])
		end
		local entree = sortie
		sortie = {}
		local m = #entree
		for j = 1, m do
			local p, q = entree[j], entree[j % m + 1]
			local dp, dq = dedans(p), dedans(q)
			if dp >= 0 then
				table.insert(sortie, p)
			end
			if (dp >= 0) ~= (dq >= 0) then
				local t = dp / (dp - dq)
				table.insert(sortie, { p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t })
			end
		end
	end
	return sortie
end

-- Faces planes d'une pièce (monde) : { pts = {Vector3}, id = NormalId } ; nil si la forme est inconnue.
local function facesPiece(p: BasePart): { { pts: { Vector3 }, id: Enum.NormalId } }?
	local h = p.Size / 2
	local cf = p.CFrame
	local forme = "bloc"
	if p:IsA("WedgePart") then
		forme = "coin"
	elseif p:IsA("Part") then
		local s = (p :: Part).Shape
		if s == Enum.PartType.Wedge then
			forme = "coin"
		elseif s == Enum.PartType.Cylinder then
			forme = "cylindre"
		elseif s ~= Enum.PartType.Block then
			return nil
		end
	elseif p:IsA("SpawnLocation") or p:IsA("Seat") or p:IsA("VehicleSeat") then
		forme = "bloc"
	else
		return nil -- MeshPart, Union, TrussPart, CornerWedge… : forme exacte inconnue
	end
	local function monde(liste: { Vector3 }): { Vector3 }
		local r = table.create(#liste)
		for i, v in liste do
			r[i] = cf:PointToWorldSpace(v)
		end
		return r
	end
	local x, y, z = h.X, h.Y, h.Z
	if forme == "bloc" then
		return {
			{ id = Enum.NormalId.Right, pts = monde({ Vector3.new(x, -y, -z), Vector3.new(x, y, -z), Vector3.new(x, y, z), Vector3.new(x, -y, z) }) },
			{ id = Enum.NormalId.Left, pts = monde({ Vector3.new(-x, -y, -z), Vector3.new(-x, y, -z), Vector3.new(-x, y, z), Vector3.new(-x, -y, z) }) },
			{ id = Enum.NormalId.Top, pts = monde({ Vector3.new(-x, y, -z), Vector3.new(x, y, -z), Vector3.new(x, y, z), Vector3.new(-x, y, z) }) },
			{ id = Enum.NormalId.Bottom, pts = monde({ Vector3.new(-x, -y, -z), Vector3.new(x, -y, -z), Vector3.new(x, -y, z), Vector3.new(-x, -y, z) }) },
			{ id = Enum.NormalId.Back, pts = monde({ Vector3.new(-x, -y, z), Vector3.new(x, -y, z), Vector3.new(x, y, z), Vector3.new(-x, y, z) }) },
			{ id = Enum.NormalId.Front, pts = monde({ Vector3.new(-x, -y, -z), Vector3.new(x, -y, -z), Vector3.new(x, y, -z), Vector3.new(-x, y, -z) }) },
		}
	elseif forme == "coin" then
		-- Coin de Roblox : côté haut à l'arrière (+Z), pente tournée vers l'avant (-Z).
		local A, B, C, D = Vector3.new(-x, -y, -z), Vector3.new(x, -y, -z), Vector3.new(x, -y, z), Vector3.new(-x, -y, z)
		local E, F = Vector3.new(-x, y, z), Vector3.new(x, y, z)
		return {
			{ id = Enum.NormalId.Bottom, pts = monde({ A, B, C, D }) },
			{ id = Enum.NormalId.Back, pts = monde({ D, C, F, E }) },
			{ id = Enum.NormalId.Front, pts = monde({ A, B, F, E }) },
			{ id = Enum.NormalId.Left, pts = monde({ A, D, E }) },
			{ id = Enum.NormalId.Right, pts = monde({ B, C, F }) },
		}
	end
	-- Cylindre : axe X, rayon = la plus petite de Y et Z ; seuls les deux disques sont plats.
	local r = math.min(y, z)
	local faces = {}
	for _, cote in { 1, -1 } do
		local pts = {}
		for k = 0, 15 do
			local t = k / 16 * math.pi * 2
			table.insert(pts, Vector3.new(cote * x, r * math.cos(t), r * math.sin(t)))
		end
		table.insert(faces, { id = if cote > 0 then Enum.NormalId.Right else Enum.NormalId.Left, pts = monde(pts) })
	end
	return faces
end

-- Nom court d'un groupe de pièces : la pièce seule, ou leur plus proche ancêtre commun.
local function nomGroupe(pieces: { BasePart }, racine: Instance): string
	if #pieces == 1 then
		return pieces[1]:GetFullName()
	end
	local commun: Instance? = pieces[1].Parent
	for i = 2, #pieces do
		while commun and not pieces[i]:IsDescendantOf(commun) do
			commun = commun.Parent
		end
	end
	return (if commun then commun:GetFullName() else racine:GetFullName()) .. " (" .. #pieces .. " pièces)"
end

local function verifierMap(commande: any, rendre: (any) -> ())
	local debut = os.clock()
	local racine: Instance = workspace
	if type(commande.cible) == "string" and commande.cible ~= "" then
		local inst, err = chercherCible(commande.cible)
		if not inst then
			return rendre({ ok = false, erreurs = { err } })
		end
		racine = inst :: Instance
	end
	local tol = math.clamp(tonumber(commande.tolerance) or 0.02, 0.001, 0.2) -- faces : écart toléré
	local contact = 0.05 -- deux pièces à moins de 0,05 stud se touchent
	local ecartMax = math.clamp(tonumber(commande.ecartMax) or 3, 0.1, 50)
	local quoi = type(commande.verifications) == "table" and commande.verifications
		or { "faces", "fentes", "doublons", "flottantes", "articulations", "apparitions", "perdues", "collisions", "passages", "trous", "marches", "portes", "performance" }
	local faire = {}
	for _, v in quoi do
		faire[v] = true
	end
	local maxListe = 60
	local limiteTemps = debut + 100
	local coupe = false

	local souffle = os.clock()
	local function souffler()
		if os.clock() - souffle > 0.04 then
			task.wait()
			souffle = os.clock()
		end
	end

	-- Objets ignorés : personnages (Humanoid), outils, accessoires, caméra, attribut LupoIgnorer = true.
	local cacheIgnore: { [Instance]: boolean } = {}
	local function ignore(inst: Instance): boolean
		local chaine = {}
		local res = false
		local x: Instance? = inst
		while x and x ~= game do
			local c = cacheIgnore[x]
			if c ~= nil then
				res = c
				break
			end
			table.insert(chaine, x)
			if x:GetAttribute("LupoIgnorer") == true or x:IsA("Tool") or x:IsA("Accessory") or x:IsA("Camera") or (x:IsA("Model") and x:FindFirstChildOfClass("Humanoid") ~= nil) then
				res = true
				break
			end
			x = x.Parent
		end
		for _, y in chaine do
			cacheIgnore[y] = res
		end
		return res
	end

	local pieces: { BasePart } = {}
	local descendants = racine:GetDescendants()
	if racine:IsA("BasePart") then
		table.insert(descendants, racine)
	end
	for i, d in descendants do
		if d:IsA("BasePart") and not d:IsA("Terrain") and not ignore(d) then
			table.insert(pieces, d)
		end
		if i % 2000 == 0 then
			souffler()
		end
	end
	-- Avec une cible : les pièces voisines du reste du Workspace (sol, SpawnLocation, murs…)
	-- comptent aussi, placées après celles de la cible (index > nbInternes). Un problème entre deux
	-- voisines seulement n'est pas signalé : il n'a rien à voir avec ce qui est vérifié.
	local nbInternes = #pieces
	local dedans: { [Instance]: boolean } = {}
	for _, p in pieces do
		dedans[p] = true
	end
	local function boiteMonde(p: BasePart): (Vector3, Vector3)
		local cf, h = p.CFrame, p.Size / 2
		local X, Y, Z = cf.XVector, cf.YVector, cf.ZVector
		local e = Vector3.new(
			math.abs(X.X) * h.X + math.abs(Y.X) * h.Y + math.abs(Z.X) * h.Z,
			math.abs(X.Y) * h.X + math.abs(Y.Y) * h.Y + math.abs(Z.Y) * h.Z,
			math.abs(X.Z) * h.X + math.abs(Y.Z) * h.Y + math.abs(Z.Z) * h.Z
		)
		return cf.Position - e, cf.Position + e
	end
	if racine ~= workspace and nbInternes > 0 then
		local x0, y0, z0, x1, y1, z1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
		for _, p in pieces do
			local a, b = boiteMonde(p)
			x0, y0, z0 = math.min(x0, a.X), math.min(y0, a.Y), math.min(z0, a.Z)
			x1, y1, z1 = math.max(x1, b.X), math.max(y1, b.Y), math.max(z1, b.Z)
		end
		local m = ecartMax + 1
		for i, d in workspace:GetDescendants() do
			if d:IsA("BasePart") and not d:IsA("Terrain") and not dedans[d] and not ignore(d) then
				local a, b = boiteMonde(d)
				if a.X <= x1 + m and b.X >= x0 - m and a.Y <= y1 + m and b.Y >= y0 - m and a.Z <= z1 + m and b.Z >= z0 - m then
					table.insert(pieces, d)
				end
			end
			if i % 2000 == 0 then
				souffler()
			end
		end
	end
	local function externe(i: number): boolean
		return i > nbInternes
	end
	local nb = #pieces
	local stats = { pieces = nbInternes, voisins = nb - nbInternes, sansForme = 0, faces = 0, articulations = 0 }
	local aSelectionner: { Instance } = {}
	local function selectionner(x: Instance)
		if #aSelectionner < 300 then
			table.insert(aSelectionner, x)
		end
	end
	local function visible(p: BasePart): boolean
		return p.Transparency < 0.98
	end
	-------------------------------------------------------------------- pièces en double
	-- Même classe, même forme, même position, même taille et même orientation (à 0,02 stud près) :
	-- presque toujours un code de construction lancé deux fois. Signalé même quand les copies ont le
	-- même aspect (rien ne se voit, mais collisions, poids et nombre de pièces en double).
	local doublons = {}
	local groupeDouble: { [number]: number } = {} -- index de pièce → numéro de son groupe de copies
	if faire.doublons then
		local function formeDe(p: BasePart): string
			if p:IsA("Part") then
				return p.ClassName .. ":" .. (p :: Part).Shape.Name
			elseif p:IsA("MeshPart") then
				-- MeshId vide pour un maillage fait par code : la taille d'origine du maillage départage.
				local okT, taille = pcall(function()
					return (p :: any).MeshSize
				end)
				return "MeshPart:" .. (p :: MeshPart).MeshId .. ":" .. (if okT then tostring(taille) else "")
			end
			return p.ClassName
		end
		local function memeGeometrie(a: BasePart, b: BasePart, forme: string): boolean
			local ca, cb = a.CFrame, b.CFrame
			local axA = { { ca.XVector, a.Size.X }, { ca.YVector, a.Size.Y }, { ca.ZVector, a.Size.Z } }
			local axB = { { cb.XVector, b.Size.X }, { cb.YVector, b.Size.Y }, { cb.ZVector, b.Size.Z } }
			local bout = string.match(forme, ":(%a+)$")
			if bout == "Ball" then
				return math.abs(math.min(a.Size.X, a.Size.Y, a.Size.Z) - math.min(b.Size.X, b.Size.Y, b.Size.Z)) <= 0.02
			elseif bout == "Cylinder" then
				return math.abs(axA[1][1]:Dot(axB[1][1])) > 0.9995 and math.abs(a.Size.X - b.Size.X) <= 0.02
					and math.abs(math.min(a.Size.Y, a.Size.Z) - math.min(b.Size.Y, b.Size.Z)) <= 0.02
			elseif bout == "Block" then
				-- Bloc : chaque axe de A a un axe de B parallèle (sens indifférent) de même longueur.
				for k = 1, 3 do
					local trouve = false
					for m = 1, 3 do
						if math.abs(axA[k][1]:Dot(axB[m][1])) > 0.9995 and math.abs(axA[k][2] - axB[m][2]) <= 0.02 then
							trouve = true
							break
						end
					end
					if not trouve then
						return false
					end
				end
				return true
			end
			-- Coin, maillage, union… : même orientation exacte.
			for k = 1, 3 do
				if axA[k][1]:Dot(axB[k][1]) < 0.9995 or math.abs(axA[k][2] - axB[k][2]) > 0.02 then
					return false
				end
			end
			return true
		end
		-- Décor posé sur la pièce (Decal, Texture, SurfaceGui) : deux pièces superposées qui portent
		-- des décors différents servent de support (technique courante), pas des doubles.
		local function decorSig(p: BasePart): string
			local t = {}
			for _, e in p:GetChildren() do
				if e:IsA("Decal") then
					table.insert(t, e.ClassName .. (e :: Decal).Face.Name .. (e :: Decal).Texture)
				elseif e:IsA("SurfaceGui") then
					table.insert(t, "Gui" .. (e :: SurfaceGui).Face.Name .. e.Name)
				end
			end
			table.sort(t)
			return table.concat(t, "|")
		end
		local seaux: { [string]: { number } } = {}
		local cles = {}
		for i, p in pieces do
			local c = p.Position
			local forme = formeDe(p)
			local cle = string.format("%s|%d|%d|%d", forme, math.round(c.X / 0.05), math.round(c.Y / 0.05), math.round(c.Z / 0.05))
			local s = seaux[cle]
			if not s then
				s = {}
				seaux[cle] = s
				table.insert(cles, cle)
			end
			table.insert(s, i)
			if i % 1000 == 0 then
				souffler()
			end
		end
		local listeDoubles = {}
		for _, cle in cles do
			local s = seaux[cle]
			if #s >= 2 then
				local forme = string.match(cle, "^[^|]+") :: string
				local pris: { [number]: boolean } = {}
				for x = 1, #s do
					if not pris[s[x]] then
						local groupe = { s[x] }
						for y = x + 1, #s do
							local px, py = pieces[s[x]], pieces[s[y]]
							-- Une visible qu'on traverse + une invisible solide = affichage + collision (voulu).
							if not pris[s[y]] and px.CanCollide == py.CanCollide and visible(px) == visible(py)
								and memeGeometrie(px, py, forme) and decorSig(px) == decorSig(py) then
								pris[s[y]] = true
								table.insert(groupe, s[y])
							end
						end
						local interne = false
						for _, i in groupe do
							interne = interne or not externe(i)
						end
						if #groupe >= 2 and interne then
							table.sort(groupe) -- les pièces de la cible d'abord, dans l'ordre de l'arbre
							table.insert(listeDoubles, groupe)
							for _, i in groupe do
								groupeDouble[i] = #listeDoubles
							end
						end
					end
				end
			end
		end
		for _, groupe in listeDoubles do
			if #doublons >= maxListe then
				break
			end
			local p1 = pieces[groupe[1]]
			local memeAsp = true
			local noms = {}
			for k, i in groupe do
				local p = pieces[i]
				if k > 1 then
					selectionner(p)
					memeAsp = memeAsp and p.Color == p1.Color and p.Material == p1.Material and p.Transparency == p1.Transparency
				end
				if #noms < 4 then
					table.insert(noms, p:GetFullName())
				end
			end
			table.insert(doublons, { noms = noms, nombre = #groupe, memeAspect = memeAsp, pos = posTexte(p1.Position) })
		end
		stats.doublonsTotal = #listeDoubles
	end

	-------------------------------------------------------------------- faces superposées
	local superposees = {}
	local identiques = 0
	if faire.faces then
		-- Faces regroupées par direction (normale arrondie) puis triées par distance du plan.
		local groupes: { [string]: { any } } = {}
		for i, p in pieces do
			if visible(p) then
				local faces = facesPiece(p)
				if not faces then
					stats.sansForme += 1
				else
					local centre = p.Position
					for _, f in faces do
						local a, b, c = f.pts[1], f.pts[2], f.pts[3]
						local n = (b - a):Cross(c - a)
						if n.Magnitude > 1e-6 then
							n = n.Unit
							if n:Dot(a - centre) < 0 then
								n = -n
							end
							local kx, ky, kz = math.round(n.X * 500), math.round(n.Y * 500), math.round(n.Z * 500)
							local cle = string.format("%d|%d|%d", kx, ky, kz)
							local g = groupes[cle]
							if not g then
								g = {}
								groupes[cle] = g
							end
							table.insert(g, { i = i, pts = f.pts, id = f.id, n = n, d = n.X * a.X + n.Y * a.Y + n.Z * a.Z })
							stats.faces += 1
						end
					end
				end
			end
			if i % 300 == 0 then
				souffler()
			end
		end

		local decors: { [BasePart]: { [Enum.NormalId]: boolean } } = {}
		local function decorSur(p: BasePart, id: Enum.NormalId): boolean
			local d = decors[p]
			if not d then
				d = {}
				for _, e in p:GetChildren() do
					if e:IsA("Decal") or e:IsA("SurfaceGui") then
						d[(e :: any).Face] = true
					elseif e:IsA("SurfaceAppearance") then
						for _, v in VECTEURS_FACES do
							d[v.id] = true
						end
					end
				end
				decors[p] = d
			end
			return d[id] == true
		end
		local function memeAspect(a: BasePart, b: BasePart, fa: any, fb: any): boolean
			return a.Color == b.Color and a.Material == b.Material and a.MaterialVariant == b.MaterialVariant
				and a.Transparency == 0 and b.Transparency == 0 and a.Reflectance == b.Reflectance
				and not decorSur(a, fa.id) and not decorSur(b, fb.id)
		end

		for _, g in groupes do
			table.sort(g, function(a, b)
				return a.d < b.d
			end)
		end
		-- Zone cachée par ce qui est collé contre elle (ex. le dessous d'objets posés sur le sol ou le
		-- terrain) : petit rayon qui part de l'intérieur des deux pièces en cause (ignorées) et
		-- traverse la face vers l'extérieur ; s'il touche aussitôt quelque chose, la zone est couverte.
		local rayonCache = RaycastParams.new()
		rayonCache.FilterType = Enum.RaycastFilterType.Exclude
		local function cache(pa: BasePart, pb: BasePart, n: Vector3, pt: Vector3): boolean
			rayonCache.FilterDescendantsInstances = { pa, pb }
			return workspace:Raycast(pt - n * 0.03, n * 0.06, rayonCache) ~= nil
		end

		local paires: { [string]: any } = {}
		local listePaires = {}
		local cachees = 0
		for _, g in groupes do
			if os.clock() > limiteTemps then
				coupe = true
				break
			end
			-- Repère 2D commun au groupe (même normale).
			local n0: Vector3 = g[1].n
			local u = (if math.abs(n0.Y) < 0.9 then Vector3.yAxis else Vector3.xAxis):Cross(n0).Unit
			local v = n0:Cross(u)
			-- Grappes de plans proches (écart ≤ tol de proche en proche), puis balayage en 2D.
			local k = 1
			while k <= #g do
				local fin = k
				while fin < #g and g[fin + 1].d - g[fin].d <= tol do
					fin += 1
				end
				if fin > k then
					local grappe = {}
					for m = k, fin do
						local f = g[m]
						local q = table.create(#f.pts)
						local umin, umax, vmin, vmax = math.huge, -math.huge, math.huge, -math.huge
						for j, pt in f.pts do
							local pu = pt.X * u.X + pt.Y * u.Y + pt.Z * u.Z
							local pv = pt.X * v.X + pt.Y * v.Y + pt.Z * v.Z
							q[j] = { pu, pv }
							umin, umax = math.min(umin, pu), math.max(umax, pu)
							vmin, vmax = math.min(vmin, pv), math.max(vmax, pv)
						end
						if airePoly(q) < 0 then
							local r = {}
							for j = #q, 1, -1 do
								table.insert(r, q[j])
							end
							q = r
						end
						f.q, f.umin, f.umax, f.vmin, f.vmax = q, umin, umax, vmin, vmax
						table.insert(grappe, f)
					end
					table.sort(grappe, function(a, b)
						return a.umin < b.umin
					end)
					for a = 1, #grappe do
						local fa = grappe[a]
						for b = a + 1, #grappe do
							local fb = grappe[b]
							if fb.umin >= fa.umax - 0.01 then
								break
							end
							if fa.i ~= fb.i and not (externe(fa.i) and externe(fb.i)) and math.abs(fa.d - fb.d) <= tol and fb.vmin < fa.vmax - 0.01 and fa.vmin < fb.vmax - 0.01 then
								local inter = couperPoly(fa.q, fb.q)
								local aire = if #inter >= 3 then airePoly(inter) else 0
								if aire > 0.01 then
									local pa, pb = pieces[fa.i], pieces[fb.i]
									-- Centre de la zone commune, remis dans le monde.
									local cu, cv = 0, 0
									for _, pt in inter do
										cu += pt[1]
										cv += pt[2]
									end
									cu, cv = cu / #inter, cv / #inter
									local pos = u * cu + v * cv + n0 * fa.d
									if groupeDouble[fa.i] ~= nil and groupeDouble[fa.i] == groupeDouble[fb.i] then
										-- Copies exactes : déjà dans « pièces en double ».
										continue
									elseif memeAspect(pa, pb, fa, fb) then
										identiques += 1
									elseif cache(pa, pb, n0, pos) then
										cachees += 1
									else
										local i1, i2 = math.min(fa.i, fb.i), math.max(fa.i, fb.i)
										local cle = i1 .. ":" .. i2
										local e = paires[cle]
										if not e then
											e = { a = i1, b = i2, faces = {}, aire = 0, ecart = 0, pos = posTexte(pos) }
											paires[cle] = e
											table.insert(listePaires, e)
										end
										e.aire += aire
										e.ecart = math.max(e.ecart, math.abs(fa.d - fb.d))
										table.insert(e.faces, fa.id.Name)
									end
								end
							end
						end
						souffler()
					end
				end
				k = fin + 1
			end
		end
		table.sort(listePaires, function(a, b)
			return a.aire > b.aire
		end)
		for _, e in listePaires do
			if #superposees >= maxListe then
				break
			end
			local pa, pb = pieces[e.a], pieces[e.b]
			-- La plus petite des deux = celle à déplacer d'abord.
			local va, vb = pa.Size.X * pa.Size.Y * pa.Size.Z, pb.Size.X * pb.Size.Y * pb.Size.Z
			local petite = if va <= vb then pa else pb
			selectionner(petite)
			-- En double : même centre et même boîte (les faces communes seules ne suffisent pas).
			local function tri(v: Vector3): { number }
				local t = { v.X, v.Y, v.Z }
				table.sort(t)
				return t
			end
			local ta, tb = tri(pa.Size), tri(pb.Size)
			local double = (pa.Position - pb.Position).Magnitude < 0.02 and math.abs(ta[1] - tb[1]) < 0.02
				and math.abs(ta[2] - tb[2]) < 0.02 and math.abs(ta[3] - tb[3]) < 0.02
			table.insert(superposees, {
				a = pa:GetFullName(),
				b = pb:GetFullName(),
				petite = petite:GetFullName(),
				faces = e.faces,
				aire = arrondi(e.aire, 0.01),
				ecart = arrondi(e.ecart, 0.001),
				double = double,
				pos = e.pos,
			})
		end
		stats.superposeesTotal = #listePaires
		stats.cachees = cachees
	end

	-------------------------------------------------------------------- fentes de lumière
	-- Deux pièces opaques posées bout à bout sans recouvrement (joint à fleur) ou séparées d'une
	-- fente fine (jusqu'à 0,5 stud) : la lumière passe par le joint (trait clair dans un coin de mur,
	-- sous un mur, sous le plafond). Cherché depuis la tranche d'un panneau (mur, sol, plafond :
	-- épaisseur ≤ 2 studs, les deux autres côtés ≥ 4) : la face de l'autre pièce doit couvrir toute
	-- l'épaisseur du panneau sur au moins 1 stud de long, et l'air doit être libre des deux côtés du
	-- joint (un tapis posé contre un mur ne laisse rien passer : le sol est dessous).
	-- Bon joint : enfoncer l'une dans l'autre de 0,1 à 0,3 stud.
	local fentes = {}
	if faire.fentes and not coupe then
		local FENTE_MAX = 0.5
		local A_FLEUR = 0.002
		local indice: { [BasePart]: number } = {}
		for i, p in pieces do
			indice[p] = i
		end
		local function bloc(p: BasePart): boolean
			return p:IsA("Part") and (p :: Part).Shape == Enum.PartType.Block and p.Transparency < 0.2
		end
		local chercher = OverlapParams.new()
		chercher.MaxParts = 40
		local rayon = RaycastParams.new()
		rayon.FilterType = Enum.RaycastFilterType.Exclude
		local vues: { [string]: boolean } = {}
		local liste = {}
		for ia, A in pieces do
			if os.clock() > limiteTemps then
				coupe = true
				break
			end
			if ia % 100 == 0 then
				souffler()
			end
			if not bloc(A) then
				continue
			end
			local s = A.Size
			local tailles = { s.X, s.Y, s.Z }
			local tri = table.clone(tailles)
			table.sort(tri)
			if tri[1] > 2 or tri[2] < 4 then
				continue -- pas un panneau
			end
			local cf = A.CFrame
			local axes = { cf.XVector, cf.YVector, cf.ZVector }
			local fin = if tailles[1] == tri[1] then 1 elseif tailles[2] == tri[1] then 2 else 3
			local t = tailles[fin]
			local w = axes[fin]
			for k = 1, 3 do
				if k == fin then
					continue -- grande face du panneau : pas une tranche
				end
				local m = 6 - k - fin -- axe de la longueur de la tranche
				local l = axes[m]
				local hl = tailles[m] / 2
				for _, sens in { 1, -1 } do
					local n = axes[k] * sens
					local c = cf.Position + n * (tailles[k] / 2)
					-- Boîte devant la tranche, un peu plus petite qu'elle (les voisins de côté n'y sont pas).
					local tb = { 0, 0, 0 }
					tb[k] = FENTE_MAX + A_FLEUR
					tb[fin] = math.max(t - 0.02, 0.01)
					tb[m] = math.max(tailles[m] - 0.02, 0.01)
					chercher.FilterDescendantsInstances = { A }
					chercher.FilterType = Enum.RaycastFilterType.Exclude
					local ok, autour = pcall(function()
						return workspace:GetPartBoundsInBox(cf.Rotation + (c + n * ((FENTE_MAX - A_FLEUR) / 2)), Vector3.new(tb[1], tb[2], tb[3]), chercher)
					end)
					if not ok then
						continue
					end
					for _, B in autour do
						local ib = indice[B]
						if not ib or not bloc(B) or (externe(ia) and externe(ib)) then
							continue
						end
						if groupeDouble[ia] ~= nil and groupeDouble[ia] == groupeDouble[ib] then
							continue
						end
						-- Face de B tournée vers A (normale -n).
						local cb = B.CFrame
						local axB = { cb.XVector, cb.YVector, cb.ZVector }
						local tB = { B.Size.X, B.Size.Y, B.Size.Z }
						local j, sigma = 0, 0
						for q = 1, 3 do
							local d = axB[q]:Dot(n)
							if math.abs(d) > 0.999 then
								j, sigma = q, if d > 0 then -1 else 1
								break
							end
						end
						if j == 0 then
							continue -- B de biais
						end
						local nb = axB[j] * sigma
						local centreB = cb.Position + nb * (tB[j] / 2)
						local ecart = n:Dot(centreB - c)
						if ecart < -A_FLEUR or ecart > FENTE_MAX then
							continue -- enfoncée (bon joint) ou trop loin
						end
						-- Zone commune dans le plan de la tranche (repère w, l centré sur c).
						local ja, jb = 0, 0
						for q = 1, 3 do
							if q ~= j then
								if ja == 0 then
									ja = q
								else
									jb = q
								end
							end
						end
						local ua, ub = axB[ja] * (tB[ja] / 2), axB[jb] * (tB[jb] / 2)
						local coinsB = { centreB - ua - ub, centreB + ua - ub, centreB + ua + ub, centreB - ua + ub }
						local qB = {}
						for z, pt in coinsB do
							local r = pt - c
							qB[z] = { r:Dot(w), r:Dot(l) }
						end
						if airePoly(qB) < 0 then
							qB = { qB[4], qB[3], qB[2], qB[1] }
						end
						local hw = t / 2
						local qA = { { -hw, -hl }, { hw, -hl }, { hw, hl }, { -hw, hl } }
						local inter = couperPoly(qA, qB)
						if #inter < 3 then
							continue
						end
						local w0, w1, l0, l1 = math.huge, -math.huge, math.huge, -math.huge
						local cu, cv = 0, 0
						for _, pt in inter do
							w0, w1 = math.min(w0, pt[1]), math.max(w1, pt[1])
							l0, l1 = math.min(l0, pt[2]), math.max(l1, pt[2])
							cu += pt[1]
							cv += pt[2]
						end
						if w1 - w0 < t - 0.01 or l1 - l0 < 1 then
							continue -- ne couvre pas toute l'épaisseur, ou trop court
						end
						local cle = math.min(ia, ib) .. ":" .. math.max(ia, ib)
						if vues[cle] then
							continue
						end
						-- Air libre des deux côtés du joint (rayons depuis l'intérieur de A, le long de l'épaisseur).
						local joint = c + w * (cu / #inter) + l * (cv / #inter)
						local depart = joint - n * math.min(0.05, tailles[k] / 4)
						rayon.FilterDescendantsInstances = { A, B }
						local ferme = workspace:Raycast(depart, w * (hw + 0.2), rayon) ~= nil
							or workspace:Raycast(depart, -w * (hw + 0.2), rayon) ~= nil
						if ferme then
							continue
						end
						vues[cle] = true
						table.insert(liste, {
							ia = ia,
							a = A:GetFullName(),
							b = B:GetFullName(),
							type = if ecart <= A_FLEUR then "joint" else "fente",
							ecart = arrondi(math.max(ecart, 0), 0.001),
							longueur = arrondi(l1 - l0, 0.1),
							epaisseur = arrondi(t, 0.01),
							pos = posTexte(joint),
						})
					end
				end
			end
		end
		-- Les vraies fentes d'abord, puis les plus longs joints.
		table.sort(liste, function(x, y)
			if x.type ~= y.type then
				return x.type == "fente"
			end
			return x.longueur > y.longueur
		end)
		for _, e in liste do
			if #fentes >= maxListe then
				break
			end
			selectionner(pieces[e.ia])
			e.ia = nil
			table.insert(fentes, e)
		end
		stats.fentesTotal = #liste
	end

	-------------------------------------------------------------------- contacts (flottantes)
	local flottantes = {}
	local libres = {}
	-- Assemblage « tenu » : ancré, ou soudé à une pièce ancrée.
	local tenue: { [BasePart]: boolean } = {}
	local function estTenue(p: BasePart): boolean
		if p.Anchored then
			return true
		end
		local t = tenue[p]
		if t ~= nil then
			return t
		end
		local ok, racineAsm = pcall(function()
			return p.AssemblyRootPart
		end)
		local res = false
		if ok and racineAsm then
			res = racineAsm.Anchored
		else
			for _, q in p:GetConnectedParts(true) do
				if q.Anchored then
					res = true
					break
				end
			end
		end
		tenue[p] = res
		return res
	end

	if faire.flottantes and not coupe then
		-- Boîtes orientées + boîtes alignées (monde).
		local boites = table.create(nb)
		local grands = {}
		local cellule = 16
		local grille: { [string]: { number } } = {}
		for i, p in pieces do
			local cf = p.CFrame
			local h = p.Size / 2
			local X, Y, Z = cf.XVector, cf.YVector, cf.ZVector
			local ex = math.abs(X.X) * h.X + math.abs(Y.X) * h.Y + math.abs(Z.X) * h.Z
			local ey = math.abs(X.Y) * h.X + math.abs(Y.Y) * h.Y + math.abs(Z.Y) * h.Z
			local ez = math.abs(X.Z) * h.X + math.abs(Y.Z) * h.Y + math.abs(Z.Z) * h.Z
			local c = cf.Position
			local b = {
				c = c, X = X, Y = Y, Z = Z, hx = h.X, hy = h.Y, hz = h.Z,
				min = Vector3.new(c.X - ex, c.Y - ey, c.Z - ez), max = Vector3.new(c.X + ex, c.Y + ey, c.Z + ez),
			}
			boites[i] = b
			if math.max(ex, ey, ez) * 2 > cellule * 4 then
				table.insert(grands, i)
				b.grand = true
			else
				for gx = math.floor(b.min.X / cellule), math.floor(b.max.X / cellule) do
					for gy = math.floor(b.min.Y / cellule), math.floor(b.max.Y / cellule) do
						for gz = math.floor(b.min.Z / cellule), math.floor(b.max.Z / cellule) do
							local cle = gx .. "," .. gy .. "," .. gz
							local l = grille[cle]
							if not l then
								l = {}
								grille[cle] = l
							end
							table.insert(l, i)
						end
					end
				end
			end
			if i % 500 == 0 then
				souffler()
			end
		end

		-- Écart entre deux boîtes orientées (axes séparateurs) : ≤ 0 = elles se chevauchent.
		local function separation(a: any, b: any): (number, Vector3)
			local T = b.c - a.c
			local meilleur, axe = -math.huge, Vector3.yAxis
			local function essayer(L: Vector3)
				local m = L.Magnitude
				if m < 1e-4 then
					return
				end
				L = L / m
				local ra = a.hx * math.abs(a.X:Dot(L)) + a.hy * math.abs(a.Y:Dot(L)) + a.hz * math.abs(a.Z:Dot(L))
				local rb = b.hx * math.abs(b.X:Dot(L)) + b.hy * math.abs(b.Y:Dot(L)) + b.hz * math.abs(b.Z:Dot(L))
				local s = math.abs(T:Dot(L)) - ra - rb
				if s > meilleur then
					meilleur, axe = s, L
				end
			end
			essayer(a.X)
			essayer(a.Y)
			essayer(a.Z)
			essayer(b.X)
			essayer(b.Y)
			essayer(b.Z)
			if meilleur > ecartMax then
				return meilleur, axe
			end
			for _, A in { a.X, a.Y, a.Z } do
				for _, B in { b.X, b.Y, b.Z } do
					essayer(A:Cross(B))
				end
			end
			return meilleur, axe
		end

		-- Groupes de pièces qui se touchent (union-find).
		local parent = table.create(nb)
		for i = 1, nb do
			parent[i] = i
		end
		local function chef(i: number): number
			while parent[i] ~= i do
				parent[i] = parent[parent[i]]
				i = parent[i]
			end
			return i
		end
		local proches = {}
		local vu = table.create(nb, 0)
		local function comparer(i: number, j: number)
			local a, b = boites[i], boites[j]
			if a.min.X - ecartMax > b.max.X or b.min.X - ecartMax > a.max.X
				or a.min.Y - ecartMax > b.max.Y or b.min.Y - ecartMax > a.max.Y
				or a.min.Z - ecartMax > b.max.Z or b.min.Z - ecartMax > a.max.Z then
				return
			end
			local s, axe = separation(a, b)
			if s <= contact then
				local ci, cj = chef(i), chef(j)
				if ci ~= cj then
					parent[ci] = cj
				end
			elseif s <= ecartMax then
				table.insert(proches, { i = i, j = j, s = s, axe = axe })
			end
		end
		for i = 1, nb do
			local b = boites[i]
			if not b.grand then
				local m = ecartMax
				for gx = math.floor((b.min.X - m) / cellule), math.floor((b.max.X + m) / cellule) do
					for gy = math.floor((b.min.Y - m) / cellule), math.floor((b.max.Y + m) / cellule) do
						for gz = math.floor((b.min.Z - m) / cellule), math.floor((b.max.Z + m) / cellule) do
							local l = grille[gx .. "," .. gy .. "," .. gz]
							if l then
								for _, j in l do
									if j > i and vu[j] ~= i then
										vu[j] = i
										comparer(i, j)
									end
								end
							end
						end
					end
				end
			end
			for _, j in grands do
				if j ~= i and (not b.grand or j > i) then
					comparer(i, j)
				end
			end
			if os.clock() > limiteTemps then
				coupe = true
				break
			end
			souffler()
		end

		-- Groupes : volume, pièces, visibles, tenus.
		local groupes: { [number]: any } = {}
		for i = 1, nb do
			local c = chef(i)
			local g = groupes[c]
			if not g then
				g = { pieces = {}, idx = {}, volume = 0, visible = false, tenu = true, interne = false, bas = math.huge }
				groupes[c] = g
			end
			local p = pieces[i]
			g.interne = g.interne or not externe(i)
			table.insert(g.pieces, p)
			table.insert(g.idx, i)
			g.volume += p.Size.X * p.Size.Y * p.Size.Z
			g.visible = g.visible or visible(p)
			g.tenu = g.tenu and estTenue(p)
			g.bas = math.min(g.bas, boites[i].min.Y)
		end
		-- Pour chaque groupe, l'écart le plus petit vers un groupe plus gros que lui.
		local candidats: { [number]: any } = {}
		for _, pr in proches do
			local ci, cj = chef(pr.i), chef(pr.j)
			if ci ~= cj then
				local gi, gj = groupes[ci], groupes[cj]
				local petit, gros, iPetit, iGros = ci, cj, pr.i, pr.j
				if gi.volume > gj.volume or (gi.volume == gj.volume and ci > cj) then
					petit, gros, iPetit, iGros = cj, ci, pr.j, pr.i
				end
				local c = candidats[petit]
				if not c or pr.s < c.s then
					candidats[petit] = { s = pr.s, axe = pr.axe, iPetit = iPetit, iGros = iGros, gros = gros }
				end
			end
		end
		-- Le terrain n'est pas une pièce : écart sous chaque groupe mesuré par des rayons vers le bas,
		-- depuis les coins les plus bas de ses pièces les plus basses.
		local okT, cellules = pcall(function()
			return workspace.Terrain:CountCells()
		end)
		local aTerrain = okT and (cellules or 0) > 0
		local params = RaycastParams.new()
		params.FilterType = Enum.RaycastFilterType.Include
		params.FilterDescendantsInstances = { workspace.Terrain }
		local function ecartTerrain(g: any): number?
			local mini: number? = nil
			local rayons = 0
			for _, i in g.idx do
				local b = boites[i]
				if b.min.Y <= g.bas + 0.1 then
					local points = { Vector3.new(b.c.X, b.min.Y, b.c.Z) }
					for _, s in COINS do
						local pt = b.c + b.X * (s.X * b.hx) + b.Y * (s.Y * b.hy) + b.Z * (s.Z * b.hz)
						if pt.Y <= b.min.Y + 0.1 then
							table.insert(points, pt)
						end
					end
					for _, pt in points do
						rayons += 1
						local hit = workspace:Raycast(pt + Vector3.new(0, 0.05, 0), Vector3.new(0, -(ecartMax + 0.05), 0), params)
						if hit then
							local d = math.max(0, hit.Distance - 0.05)
							if not mini or d < mini then
								mini = d
							end
						end
					end
					if rayons > 40 then
						break
					end
				end
			end
			return mini
		end

		local listeFlot = {}
		for c, g in groupes do
			local cand = candidats[c]
			if g.visible and g.tenu and g.interne and (cand or aTerrain) then
				local tg = if aTerrain then ecartTerrain(g) else nil
				if not (tg and tg <= contact) then -- posé sur le terrain : pas flottant
					local pa = pieces[g.idx[1]]
					local e: any = nil
					if cand and (not tg or cand.s <= tg) then
						local pb = pieces[cand.iGros]
						pa = pieces[cand.iPetit]
						local dir = "à côté de"
						if math.abs(cand.axe.Y) > 0.7 then
							dir = if pa.Position.Y > pb.Position.Y then "au-dessus de" else "sous"
						end
						e = { ecart = cand.s, direction = dir, voisin = pb:GetFullName() }
					elseif tg then
						e = { ecart = tg, direction = "au-dessus de", voisin = "Terrain" }
					end
					if e then
						e.nom = nomGroupe(g.pieces, racine)
						e.pieces = #g.pieces
						e.ecart = arrondi(e.ecart, 0.01)
						e.pos = posTexte(pa.Position)
						e.liste = g.pieces
						table.insert(listeFlot, e)
					end
				end
			end
			souffler()
		end
		table.sort(listeFlot, function(a, b)
			return a.ecart > b.ecart
		end)
		for _, f in listeFlot do
			if #flottantes >= maxListe then
				break
			end
			for k = 1, math.min(#f.liste, 20) do
				selectionner(f.liste[k])
			end
			f.liste = nil
			table.insert(flottantes, f)
		end
		stats.flottantesTotal = #listeFlot
	end

	-------------------------------------------------------------------- articulations
	local articulations = {}
	local articulationsTotal = 0
	local function signaler(inst: Instance, probleme: string)
		articulationsTotal += 1
		if #articulations < maxListe then
			table.insert(articulations, { nom = inst:GetFullName(), classe = inst.ClassName, probleme = probleme })
			selectionner(inst)
		end
	end
	local function piece(x: any): BasePart?
		if typeof(x) == "Instance" and x:IsA("BasePart") then
			return x
		end
		return nil
	end
	local function dePiece(att: any): BasePart?
		if typeof(att) ~= "Instance" then
			return nil
		end
		local p = att.Parent
		while p and p:IsA("Bone") do
			p = p.Parent
		end
		return piece(p)
	end
	if faire.articulations and not coupe then
		-- Les articulations des personnages sont vérifiées aussi (rig cassé) ; seul LupoIgnorer les retire.
		local function marqueIgnorer(x: Instance?): boolean
			while x and x ~= game do
				if x:GetAttribute("LupoIgnorer") == true then
					return true
				end
				x = x.Parent
			end
			return false
		end
		for i, d in descendants do
			if i % 1000 == 0 then
				souffler()
			end
			if (d:IsA("JointInstance") or d:IsA("WeldConstraint") or d:IsA("NoCollisionConstraint") or d:IsA("Constraint")) and marqueIgnorer(d) then
				continue
			end
			if d:IsA("JointInstance") then
				stats.articulations += 1
				local j = d :: JointInstance
				local p0, p1 = j.Part0, j.Part1
				if not p0 or not p1 then
					signaler(d, if not p0 and not p1 then "Part0 et Part1 vides : ne relie rien" elseif not p0 then "Part0 vide : ne relie rien" else "Part1 vide : ne relie rien")
				elseif p0 == p1 then
					signaler(d, "Part0 et Part1 sont la même pièce")
				elseif not p0:IsDescendantOf(workspace) or not p1:IsDescendantOf(workspace) then
					signaler(d, "relie une pièce qui n'est pas dans le Workspace (" .. (if p0:IsDescendantOf(workspace) then p1 else p0):GetFullName() .. ")")
				elseif j.Enabled then
					local t = CFrame.identity
					if d:IsA("Motor6D") then
						t = (d :: Motor6D).Transform
					end
					local ecart = (p0.CFrame * j.C0 * t):ToObjectSpace(p1.CFrame * j.C1)
					local _, angle = ecart:ToAxisAngle()
					local dist = ecart.Position.Magnitude
					if dist > 0.05 or math.abs(angle) > math.rad(2) then
						local txt = "décalée de " .. nombre(dist) .. " stud(s) / " .. nombre(math.deg(math.abs(angle))) .. "° (C0/C1 ne collent pas à la position actuelle)"
						if p0.Anchored and p1.Anchored then
							txt ..= " : les deux pièces sont ancrées, " .. p1.Name .. " sautera si un script les désancre"
						else
							txt ..= " : " .. p1.Name .. " sautera à sa place au lancement"
						end
						signaler(d, txt)
					end
				end
			elseif d:IsA("WeldConstraint") or d:IsA("NoCollisionConstraint") then
				stats.articulations += 1
				local w = d :: any
				if (not d:IsA("WeldConstraint") or w.Enabled) and (not w.Part0 or not w.Part1) then
					signaler(d, (if w.Part0 then "Part1" else "Part0") .. " vide : ne relie rien")
				elseif w.Part0 and w.Part0 == w.Part1 then
					signaler(d, "Part0 et Part1 sont la même pièce")
				end
			elseif d:IsA("Constraint") then
				stats.articulations += 1
				local c = d :: any
				if c.Enabled then
					local deux = CONTRAINTES_DEUX[d.ClassName] == true
					if d:IsA("AlignPosition") then
						deux = c.Mode == Enum.PositionAlignmentMode.TwoAttachment
					elseif d:IsA("AlignOrientation") then
						deux = c.Mode == Enum.OrientationAlignmentMode.TwoAttachment
					end
					local a0, a1 = c.Attachment0, c.Attachment1
					local q0, q1 = dePiece(a0), dePiece(a1)
					if not a0 then
						signaler(d, "Attachment0 vide : sans effet")
					elseif deux and not a1 then
						signaler(d, "Attachment1 vide : sans effet")
					elseif not q0 or (deux and not q1) then
						signaler(d, "un attachement n'est pas dans une pièce : sans effet")
					elseif deux and q0 == q1 then
						signaler(d, "les deux attachements sont dans la même pièce : sans effet")
					elseif deux and not CONTRAINTES_DECOR[d.ClassName] and estTenue(q0) and estTenue(q1) then
						signaler(d, "les deux pièces sont ancrées (ou soudées à du fixe) : rien ne bougera")
					elseif not deux and CONTRAINTES_MOTEUR[d.ClassName] and estTenue(q0) then
						signaler(d, q0.Name .. " est ancrée (ou soudée à du fixe) : sans effet")
					end
				end
			end
		end

		-- Pièces libres : ni ancrées ni soudées à une pièce ancrée → la physique les fera bouger.
		local vus: { [Instance]: any } = {}
		local listeLibres = {}
		for i, p in pieces do
			if not externe(i) and not estTenue(p) then
				local ok, r = pcall(function()
					return p.AssemblyRootPart
				end)
				local cle = if ok and r then r else p
				local e = vus[cle]
				if not e then
					e = { liste = {} }
					vus[cle] = e
					table.insert(listeLibres, e)
				end
				table.insert(e.liste, p)
			end
		end
		table.sort(listeLibres, function(a, b)
			return #a.liste > #b.liste
		end)
		for _, e in listeLibres do
			if #libres >= maxListe then
				break
			end
			selectionner(e.liste[1])
			table.insert(libres, { nom = nomGroupe(e.liste, racine), pieces = #e.liste, pos = posTexte(e.liste[1].Position) })
		end
		stats.libresTotal = #listeLibres
	end

	-------------------------------------------------------------------- points d'apparition
	-- SpawnLocation enfouie dans une pièce (elles se traversent), ou zone au-dessus (5 studs, la
	-- place du personnage) occupée par une pièce solide : les joueurs apparaissent coincés ou dessus.
	local apparitions = {}
	if faire.apparitions and not coupe then
		local params = OverlapParams.new()
		params.FilterType = Enum.RaycastFilterType.Exclude
		for i, p in pieces do
			if p:IsA("SpawnLocation") then
				params.FilterDescendantsInstances = { p }
				local h = p.Size / 2
				local zones = {
					{ cf = p.CFrame, taille = Vector3.new(math.max(p.Size.X - 0.1, 0.05), math.max(p.Size.Y - 0.1, 0.05), math.max(p.Size.Z - 0.1, 0.05)), quoi = "dans" },
					-- Au-dessus : à partir de 0,6 stud (un tapis fin posé dessus ne gêne pas).
					{ cf = p.CFrame * CFrame.new(0, h.Y + 0.6 + 2.5, 0), taille = Vector3.new(math.max(p.Size.X - 0.2, 0.1), 5, math.max(p.Size.Z - 0.2, 0.1)), quoi = "dessus" },
				}
				local signales: { [Instance]: boolean } = {}
				for _, z in zones do
					for _, q in workspace:GetPartBoundsInBox(z.cf, z.taille, params) do
						if signales[q] or not q.CanCollide or q.Transparency >= 0.98 or (not q:IsA("Terrain") and ignore(q)) then
							continue
						end
						-- Avec une cible : seulement si la SpawnLocation ou la pièce en fait partie.
						if externe(i) and not dedans[q] then
							continue
						end
						signales[q] = true
						local nom = if q:IsA("Terrain") then "le terrain" else q:GetFullName()
						table.insert(apparitions, {
							nom = p:GetFullName(),
							probleme = if z.quoi == "dans"
								then "enfouie dans " .. nom .. " (elles se traversent) : les joueurs apparaîtront dans ou sur cette pièce"
								else nom .. " occupe la place des joueurs juste au-dessus : ils apparaîtront coincés ou par-dessus",
							pos = posTexte(p.Position),
						})
						selectionner(p)
						if #apparitions >= maxListe then
							break
						end
					end
				end
			end
		end
	end

	-------------------------------------------------------------------- pièces perdues
	-- 1) Sous workspace.FallenPartsDestroyHeight : détruite au lancement (pièce libre) ou zone mortelle.
	-- 2) Petit groupe isolé très loin du reste : cellules de 64 studs occupées, reliées de proche en
	--    proche ; un groupe de 10 pièces au plus, 10 fois plus petit que le reste et à 200 studs ou
	--    plus de tout autre groupe est signalé (souvent une position calculée de travers).
	local perdues = {}
	if faire.perdues and not coupe then
		local fpdh = workspace.FallenPartsDestroyHeight
		local CELLULE = 64
		local mins, maxs = table.create(nb), table.create(nb)
		local cellules: { [string]: { x: number, y: number, z: number, idx: { number } } } = {}
		local grandes = {}
		local dejaDite: { [number]: boolean } = {}
		local listePerdues = {}
		for i, p in pieces do
			local a, b = boiteMonde(p)
			mins[i], maxs[i] = a, b
			if not externe(i) and b.Y < fpdh then
				dejaDite[i] = true
				table.insert(listePerdues, {
					nom = p:GetFullName(),
					pieces = 1,
					probleme = if estTenue(p)
						then "sous la hauteur de destruction (FallenPartsDestroyHeight = " .. nombre(fpdh) .. ") : invisible pour les joueurs, mortelle pour qui y va"
						else "sous la hauteur de destruction (FallenPartsDestroyHeight = " .. nombre(fpdh) .. ") : sera détruite dès le lancement",
					distance = 0,
					pos = posTexte(p.Position),
					liste = { p },
				})
			end
			local x0, x1 = math.floor(a.X / CELLULE), math.floor(b.X / CELLULE)
			local y0, y1 = math.floor(a.Y / CELLULE), math.floor(b.Y / CELLULE)
			local z0, z1 = math.floor(a.Z / CELLULE), math.floor(b.Z / CELLULE)
			if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 512 then
				table.insert(grandes, i)
			else
				for gx = x0, x1 do
					for gy = y0, y1 do
						for gz = z0, z1 do
							local cle = gx .. "," .. gy .. "," .. gz
							local c = cellules[cle]
							if not c then
								c = { x = gx, y = gy, z = gz, idx = {} }
								cellules[cle] = c
							end
							table.insert(c.idx, i)
						end
					end
				end
			end
			if i % 1000 == 0 then
				souffler()
			end
		end
		-- Groupes de cellules voisines (26 directions).
		local groupes = {}
		local deCellule: { [string]: boolean } = {}
		local dePiece: { [number]: number } = {}
		local function nouveauGroupe(): any
			local g = { idx = {}, min = Vector3.one * math.huge, max = -Vector3.one * math.huge, chef = #groupes + 1 }
			table.insert(groupes, g)
			return g
		end
		local function ajouter(g: any, i: number)
			dePiece[i] = g.chef
			table.insert(g.idx, i)
			g.min = g.min:Min(mins[i])
			g.max = g.max:Max(maxs[i])
		end
		for cle, c in cellules do
			if not deCellule[cle] then
				local g = nouveauGroupe()
				deCellule[cle] = true
				local pile = { c }
				while #pile > 0 do
					local cc = table.remove(pile) :: any
					for _, i in cc.idx do
						if not dePiece[i] then
							ajouter(g, i)
						end
					end
					for dx = -1, 1 do
						for dy = -1, 1 do
							for dz = -1, 1 do
								local k2 = (cc.x + dx) .. "," .. (cc.y + dy) .. "," .. (cc.z + dz)
								local c2 = cellules[k2]
								if c2 and not deCellule[k2] then
									deCellule[k2] = true
									table.insert(pile, c2)
								end
							end
						end
					end
				end
				souffler()
			end
			if os.clock() > limiteTemps then
				coupe = true
				break
			end
		end
		-- Très grandes pièces (sol géant…) : chacune son groupe, puis fusion avec ceux qu'elle touche.
		local parentG = {}
		local function chefG(k: number): number
			while parentG[k] and parentG[k] ~= k do
				k = parentG[k]
			end
			return k
		end
		for k = 1, #groupes do
			parentG[k] = k
		end
		local function distBoites(a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3): number
			local dx = math.max(0, a0.X - b1.X, b0.X - a1.X)
			local dy = math.max(0, a0.Y - b1.Y, b0.Y - a1.Y)
			local dz = math.max(0, a0.Z - b1.Z, b0.Z - a1.Z)
			return math.sqrt(dx * dx + dy * dy + dz * dz)
		end
		for _, i in grandes do
			local g = nouveauGroupe()
			parentG[g.chef] = g.chef
			ajouter(g, i)
			for k = 1, #groupes - 1 do
				local h = groupes[k]
				if distBoites(g.min, g.max, h.min, h.max) <= CELLULE then
					local a, b = chefG(k), chefG(g.chef)
					if a ~= b then
						parentG[a] = b
					end
				end
			end
		end
		local finaux: { [number]: any } = {}
		local listeFinaux = {}
		for k, g in groupes do
			local c = chefG(k)
			local f = finaux[c]
			if not f then
				f = { idx = {}, min = g.min, max = g.max }
				finaux[c] = f
				table.insert(listeFinaux, f)
			else
				f.min = f.min:Min(g.min)
				f.max = f.max:Max(g.max)
			end
			for _, i in g.idx do
				table.insert(f.idx, i)
			end
		end
		-- Cœur de la map : 5 % à 95 % des centres des pièces sur chaque axe (les isolées n'en font pas
		-- partie). Une pièce perdue est aussi à 200 studs ou plus de ce cœur : des arbres espacés
		-- au milieu d'une grande map ne sont pas « perdus ».
		-- Calculé sur les groupes de plus de 10 pièces (sinon sur toutes).
		local xs, ys, zs = {}, {}, {}
		local function centres(seulGros: boolean)
			for _, f in listeFinaux do
				if not seulGros or #f.idx > 10 then
					for _, i in f.idx do
						local c = pieces[i].Position
						table.insert(xs, c.X)
						table.insert(ys, c.Y)
						table.insert(zs, c.Z)
					end
				end
			end
		end
		centres(true)
		if #xs < 10 then
			xs, ys, zs = {}, {}, {}
			centres(false)
		end
		table.sort(xs)
		table.sort(ys)
		table.sort(zs)
		local nc = #xs
		local bas, haut = math.max(1, math.floor(nc * 0.05)), math.max(1, math.ceil(nc * 0.95))
		local coeur0 = Vector3.new(xs[bas] or 0, ys[bas] or 0, zs[bas] or 0)
		local coeur1 = Vector3.new(xs[haut] or 0, ys[haut] or 0, zs[haut] or 0)
		local rayonSol = RaycastParams.new()
		rayonSol.FilterType = Enum.RaycastFilterType.Include
		rayonSol.FilterDescendantsInstances = { workspace.Terrain }
		if #listeFinaux >= 2 and #listeFinaux <= 3000 and not coupe then
			for _, f in listeFinaux do
				local n = #f.idx
				local centreBas = Vector3.new((f.min.X + f.max.X) / 2, f.min.Y, (f.min.Z + f.max.Z) / 2)
				if n <= 10 and n * 10 <= nb - n and distBoites(f.min, f.max, coeur0, coeur1) >= 200
					and not workspace:Raycast(centreBas + Vector3.new(0, 1, 0), Vector3.new(0, -8, 0), rayonSol) then
					local internes = {}
					for _, i in f.idx do
						if not externe(i) and not dejaDite[i] then
							table.insert(internes, pieces[i])
						end
					end
					if #internes > 0 then
						local mini, proche = math.huge, nil
						for _, h in listeFinaux do
							if h ~= f then
								local d = distBoites(f.min, f.max, h.min, h.max)
								if d < mini then
									mini, proche = d, h
								end
							end
						end
						if mini >= 200 and proche then
							-- Pièce du groupe voisin la plus proche (pour dire où est « le reste »).
							local centre = (f.min + f.max) / 2
							local pp, dpp = pieces[proche.idx[1]], math.huge
							for _, j in proche.idx do
								local d = distBoites(centre, centre, mins[j], maxs[j])
								if d < dpp then
									pp, dpp = pieces[j], d
								end
							end
							table.insert(listePerdues, {
								nom = nomGroupe(internes, racine),
								pieces = #internes,
								probleme = "isolée à " .. nombre(math.round(mini)) .. " studs du reste de la map (la pièce la plus proche : " .. pp:GetFullName() .. ")",
								distance = mini,
								pos = posTexte(internes[1].Position),
								liste = internes,
							})
						end
					end
				end
				souffler()
			end
		end
		table.sort(listePerdues, function(a, b)
			return a.distance > b.distance
		end)
		for _, e in listePerdues do
			if #perdues >= maxListe then
				break
			end
			for k = 1, math.min(#e.liste, 10) do
				selectionner(e.liste[k])
			end
			e.liste = nil
			e.distance = nil
			table.insert(perdues, e)
		end
		stats.perduesTotal = #listePerdues
	end

	-------------------------------------------------------------------- collisions à vérifier
	-- Invisible qui bloque (Transparency ≈ 1 + CanCollide) et grand sol / mur visible qu'on traverse
	-- (CanCollide = false sans pièce solide collée derrière). Souvent voulu (mur de bordure, décor) :
	-- l'agent juge.
	local collisions = {}
	if faire.collisions and not coupe then
		local okPS, PhysicsService = pcall(function()
			return game:GetService("PhysicsService")
		end)
		local function toucheJoueurs(p: BasePart): boolean
			if p.CollisionGroup == "Default" or not okPS then
				return true
			end
			local ok, r = pcall(function()
				return PhysicsService:CollisionGroupsAreCollidable(p.CollisionGroup, "Default")
			end)
			return not ok or r == true
		end
		local function aDecorVisible(p: BasePart): boolean
			for _, e in p:GetDescendants() do
				if (e:IsA("Decal") and (e :: Decal).Transparency < 0.98) or e:IsA("SurfaceGui") then
					return true
				end
			end
			return false
		end
		local rayon = RaycastParams.new()
		rayon.FilterType = Enum.RaycastFilterType.Exclude
		rayon.RespectCanCollide = true
		-- Pièce de collision voulue : nommée comme telle, ou posée sur un décor visible qu'on traverse
		-- (la forme simple qui sert de collision à un maillage : porte, meuble…).
		local NOMS_VOULUS = {
			"collision", "collider", "hitbox", "barrier", "barriere", "barrière", "border", "bordure", "boundary",
			"invisible", "blocker", "clip", "pivot", "anchor", "root",
		}
		-- Pièce invisible qui sert de support (lumière, particules, son, bouton…) : voulue.
		local SUPPORTS = { "Light", "ParticleEmitter", "Fire", "Smoke", "Sparkles", "Beam", "Trail", "Sound", "ProximityPrompt", "ClickDetector" }
		local function support(p: BasePart): boolean
			if p:IsA("Seat") or p:IsA("VehicleSeat") then
				return true -- siège invisible : technique normale pour s'asseoir
			end
			for _, e in p:GetChildren() do
				for _, c in SUPPORTS do
					if e:IsA(c) then
						return true
					end
				end
			end
			local m = p:FindFirstAncestorOfClass("Model")
			return m ~= nil and m.PrimaryPart == p -- pièce de pivot d'un modèle
		end
		local function nomVoulu(p: BasePart): boolean
			local n = string.lower(p.Name)
			for _, mot in NOMS_VOULUS do
				if string.find(n, mot, 1, true) then
					return true
				end
			end
			return false
		end
		local zone = OverlapParams.new()
		zone.FilterType = Enum.RaycastFilterType.Exclude
		local function doubleDeDecor(p: BasePart): boolean
			zone.FilterDescendantsInstances = { p }
			for _, q in workspace:GetPartBoundsInBox(p.CFrame, p.Size, zone) do
				if not q.CanCollide and q.Transparency < 0.98 and not q:IsA("Terrain") then
					return true
				end
			end
			return false
		end
		local liste = {}
		for i = 1, nbInternes do
			local p = pieces[i]
			local s = p.Size
			local a, b = boiteMonde(p)
			local e = (b - a) / 2
			if p.CanCollide and p.Transparency >= 0.98 then
				-- Pièces libres (roues invisibles d'un véhicule…) : mécanique, pas un oubli.
				if math.max(s.X, s.Y, s.Z) >= 1 and estTenue(p) and toucheJoueurs(p) and not aDecorVisible(p)
					and not nomVoulu(p) and not support(p) and not doubleDeDecor(p) then
					table.insert(liste, {
						nom = p:GetFullName(),
						type = "bloque",
						taille = posTexte(s),
						pos = posTexte(p.Position),
						poids = e.X * e.Y + e.Y * e.Z + e.X * e.Z,
						p = p,
					})
				end
			elseif not p.CanCollide and p.Transparency < 0.5 and estTenue(p)
				-- Pièces simples seulement : un maillage traversable (feuillage, lierre…) est presque toujours voulu.
				and (p:IsA("Part") or p:IsA("WedgePart") or p:IsA("CornerWedgePart"))
				and math.min(s.X, s.Y, s.Z) >= 0.05 and not aDecorVisible(p)
				and p.Material ~= Enum.Material.Neon and p.Material ~= Enum.Material.ForceField then
				-- Forme de sol (fin en hauteur, large) ou de mur (haut, large, fin).
				local axe: Vector3? = nil
				local epais = 0
				if e.Y <= 1 and e.X >= 2 and e.Z >= 2 then
					axe, epais = Vector3.yAxis, e.Y
				elseif e.Y >= 2 and math.max(e.X, e.Z) >= 2 and math.min(e.X, e.Z) <= 1 then
					if e.X <= e.Z then
						axe, epais = Vector3.xAxis, e.X
					else
						axe, epais = Vector3.zAxis, e.Z
					end
				end
				if axe then
					-- Une pièce solide collée derrière (sol de collision sous un sol décoratif) : voulu.
					-- 5 rayons (centre + 4 points vers les coins) : un simple pied sous le centre ne compte pas.
					rayon.FilterDescendantsInstances = { p }
					local c = p.Position
					local u = if axe == Vector3.xAxis then Vector3.yAxis else Vector3.xAxis
					local w = if axe == Vector3.zAxis then Vector3.yAxis else Vector3.zAxis
					local eu = math.abs(e:Dot(u)) * 0.7
					local ew = math.abs(e:Dot(w)) * 0.7
					local touches = 0
					for _, d in { Vector3.zero, u * eu + w * ew, u * eu - w * ew, -u * eu + w * ew, -u * eu - w * ew } do
						if workspace:Raycast(c + d + axe * (epais + 1.5), -axe * (2 * epais + 3), rayon) then
							touches += 1
						end
					end
					if touches < 3 then
						table.insert(liste, {
							nom = p:GetFullName(),
							type = if axe == Vector3.yAxis then "sol" else "mur",
							taille = posTexte(s),
							pos = posTexte(p.Position),
							poids = e.X * e.Y + e.Y * e.Z + e.X * e.Z,
							p = p,
						})
					end
				end
			end
			if i % 300 == 0 then
				souffler()
			end
		end
		table.sort(liste, function(x, y)
			return x.poids > y.poids
		end)
		local totaux = { bloque = 0, sol = 0, mur = 0 }
		for _, e in liste do
			totaux[e.type] += 1
			if #collisions < maxListe then
				selectionner(e.p)
				e.p = nil
				e.poids = nil
				table.insert(collisions, e)
			end
		end
		stats.collisionsTotal = #liste
		stats.collisionsTypes = totaux
	end

	-------------------------------------------------------------------- déplacements du joueur
	-- On devine où un personnage R15 peut marcher : une grille de colonnes sur la zone vérifiée,
	-- des rayons vers le bas (plusieurs étages par colonne), puis pour chaque sol la place libre
	-- au-dessus et la largeur du corps. Depuis les SpawnLocation (sinon depuis le bord de la zone),
	-- on suit les pas possibles (marcher, monter une marche, sauter, sauter par-dessus un trou).
	--   passages : zone praticable qu'on n'atteint pas, car le seul chemin vers elle est trop
	--              étroit, trop bas ou demande une marche trop haute ;
	--   trous    : trou dans le sol (rien dessous jusqu'au vide) au milieu du sol praticable ;
	--   marches  : escalier (pièces de même forme en suite) aux marches trop hautes ou irrégulières.
	-- Seuils : personnage R15 par défaut, mesurés dans Studio le 2026-11-17 (copie du personnage
	-- qui marche vers des obstacles) : seuls HumanoidRootPart, UpperTorso et LowerTorso cognent
	-- (de 1,9 à 3,95 studs du sol ; la tête traverse les plafonds) ; passage de 1,9 OK (1,8 bloque) ;
	-- marche de 2,2 OK (2,25 bloque) ; plafond à 4 OK (3,8 bloque) ; saut sur 10 OK (11 bloque,
	-- 9 raté une fois sur deux).
	local CORPS_BAS = 2 -- les jambes ne cognent pas : le corps qui touche commence vers 2 studs du sol
	local CORPS_HAUT = 4 -- haut du torse
	local CORPS_LARGE = 1.8 -- largeur minimale d'un passage
	local MARCHE = 2.2 -- marche montée sans sauter
	local SAUT = 9 -- rebord atteint d'un saut (JumpHeight 7,2 + hanches)
	local SAUT_LONG = 10 -- trou franchi d'un saut
	local RELACHE = 14 -- marche « presque » franchissable (au-delà : autre étage, pas un oubli)
	local HAUT_MIN = 3 -- moins de place au-dessus : dessous de meuble, pas un passage
	local ZONE_MIN = 16 -- zone inaccessible signalée à partir de 16 stud²
	local TROU_MIN = 1.5 -- trou signalé à partir de 1,5 stud de large dans les deux sens
	local passages, trous, marches, portes = {}, {}, {}, {}
	local deplacements: any = nil
	if (faire.passages or faire.trous or faire.portes) and not coupe and nbInternes > 0 then
		-- Zone : boîte des pièces vérifiées sans les très grands sols (la Baseplate de 2048 studs
		-- rendrait la grille trop grossière ; les rayons les touchent quand même).
		local function boiteZone(grandMax: number): (number, number, number, number, number)
			local ax0, az0, ax1, ay1, az1 = math.huge, math.huge, -math.huge, -math.huge, -math.huge
			for i = 1, nbInternes do
				local a, b = boiteMonde(pieces[i])
				if b.X - a.X <= grandMax and b.Z - a.Z <= grandMax then
					ax0, az0 = math.min(ax0, a.X), math.min(az0, a.Z)
					ax1, ay1, az1 = math.max(ax1, b.X), math.max(ay1, b.Y), math.max(az1, b.Z)
				end
			end
			return ax0, az0, ax1, ay1, az1
		end
		local x0, z0, x1, y1, z1 = boiteZone(256)
		if x0 == math.huge then
			x0, z0, x1, y1, z1 = boiteZone(math.huge)
		end
		local avecCible = racine ~= workspace
		local cx0, cz0, cx1, cz1 = x0 - 1, z0 - 1, x1 + 1, z1 + 1
		-- Hauteur de la cible (toutes ses pièces) : une ville sous une construction en l'air ne compte pas.
		local cy0, cy1 = math.huge, -math.huge
		for i = 1, nbInternes do
			local a, b = boiteMonde(pieces[i])
			cy0, cy1 = math.min(cy0, a.Y), math.max(cy1, b.Y)
		end
		cy0 -= 2
		cy1 += 2
		local function dansCible(x: number, y: number, z: number): boolean
			return not avecCible or (x >= cx0 and x <= cx1 and z >= cz0 and z <= cz1 and y >= cy0 and y <= cy1)
		end
		local marge = if avecCible then 8 else 2
		-- Décalage de quelques centièmes : sans lui, les points de la grille tombent pile sur les
		-- faces des pièces (coordonnées rondes) et les rayons passent entre deux pièces jointives
		-- (vu le 2026-11-17 : on « traversait » une cloison le long du montant d'une porte).
		x0 -= marge + 0.0137
		z0 -= marge + 0.0191
		x1 += marge
		z1 += marge
		local pas = math.max(0.5, math.ceil(math.sqrt((x1 - x0) * (z1 - z0) / 25000) * 2) / 2)
		local nx = math.max(1, math.ceil((x1 - x0) / pas))
		local nz = math.max(1, math.ceil((z1 - z0) / pas))
		local nbCol = nx * nz
		local hautZone = y1 + 10
		local fond = workspace.FallenPartsDestroyHeight

		-- Personnages, outils, accessoires : ils bougent, ils ne font pas partie de la map.
		local exclus: { Instance } = {}
		local spawns: { BasePart } = {}
		for i, d in workspace:GetDescendants() do
			if (d:IsA("Model") and d:FindFirstChildOfClass("Humanoid") ~= nil) or d:IsA("Tool") or d:IsA("Accessory") then
				table.insert(exclus, d)
			elseif d:IsA("SpawnLocation") and (d :: SpawnLocation).Enabled and not ignore(d) then
				table.insert(spawns, d :: BasePart)
			end
			if i % 2000 == 0 then
				souffler()
			end
		end
		local rp = RaycastParams.new()
		rp.FilterType = Enum.RaycastFilterType.Exclude
		rp.FilterDescendantsInstances = exclus
		rp.RespectCanCollide = true
		rp.IgnoreWater = false

		-- Sols de chaque colonne, du plus haut au plus bas : LY hauteur, LH place libre au-dessus,
		-- LE état (0 enterré / dessous de meuble, 1 plafond trop bas, 2 trop étroit, 3 praticable).
		local LY, LH, LE, LC = {}, {}, {}, {}
		local premier = table.create(nbCol, 1)
		local dernier = table.create(nbCol, 0)
		local vide = table.create(nbCol, false)
		local function colX(c: number): number
			return x0 + ((c - 1) % nx + 0.5) * pas
		end
		local function colZ(c: number): number
			return z0 + ((c - 1) // nx + 0.5) * pas
		end
		local DIRS_CORPS = {
			Vector3.new(CORPS_LARGE / 2, 0, 0), Vector3.new(-CORPS_LARGE / 2, 0, 0),
			Vector3.new(0, 0, CORPS_LARGE / 2), Vector3.new(0, 0, -CORPS_LARGE / 2),
		}
		-- Rayons horizontaux depuis le centre (un rayon qui part dans une pièce ne la voit pas).
		local function largeurOk(x: number, y: number, z: number): boolean
			for _, h in { CORPS_BAS + 0.2, CORPS_HAUT - 0.4 } do
				local o = Vector3.new(x, y + h, z)
				for _, d in DIRS_CORPS do
					if workspace:Raycast(o, d, rp) then
						return false
					end
				end
			end
			return true
		end
		for c = 1, nbCol do
			local x, z = colX(c), colZ(c)
			premier[c] = #LY + 1
			local yo = hautZone
			local prevY: number? = nil
			local sols = 0
			for _ = 1, 10 do
				local r = workspace:Raycast(Vector3.new(x, yo, z), Vector3.new(0, fond - yo, 0), rp)
				if not r or r.Position.Y >= yo - 0.001 then
					break
				end
				local y = r.Position.Y
				local eau = r.Material == Enum.Material.Water
				if r.Normal.Y >= 0.6 or eau then
					sols += 1
					-- Place au-dessus : le rayon vers le haut doit retrouver la pièce touchée juste
					-- avant (sinon il part de l'intérieur d'une pièce : sol enterré sous un mur, une caisse…).
					local haut, enterre = 1e4, false
					-- (arrêté juste sous prevY : une pièce posée pile sur l'autre, comme un toit sur un
					-- mur, ne doit pas compter)
					local u = workspace:Raycast(Vector3.new(x, y + 0.05, z), Vector3.new(0, if prevY then math.max(prevY - y - 0.06, 0.01) else 100, 0), rp)
					if u then
						haut = u.Position.Y - y
					elseif prevY then
						enterre = true
					end
					local etat = 0
					if eau then
						etat, haut = 3, 1e4
					elseif enterre or haut < HAUT_MIN then
						etat = 0
					elseif haut < CORPS_HAUT then
						etat = 1
					elseif largeurOk(x, y, z) then
						etat = 3
					else
						etat = 2
					end
					table.insert(LY, y)
					table.insert(LH, haut)
					table.insert(LE, etat)
					table.insert(LC, c)
				end
				if eau or r.Instance:IsA("Terrain") then
					break -- sous la surface du terrain / de l'eau : pas regardé
				end
				prevY = y
				yo = y - 0.02
			end
			dernier[c] = #LY
			vide[c] = sols == 0
			if c % 150 == 0 then
				souffler()
				if os.clock() > limiteTemps then
					coupe = true
					break
				end
			end
		end

		if not coupe then
			local nbN = #LY
			local DIRS = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } }
			local sautCases = math.max(2, math.floor(SAUT_LONG / pas))
			local function colVoisine(c: number, dx: number, dz: number, k: number): number?
				local ix = (c - 1) % nx + dx * k
				local iz = (c - 1) // nx + dz * k
				if ix < 0 or ix >= nx or iz < 0 or iz >= nz then
					return nil
				end
				return iz * nx + ix + 1
			end
			-- Pas possibles depuis le sol a : f(b, cause, valeur). cause 0 = possible pour un R15.
			-- mode 1 : aussi les passages presque possibles (cause 1 plafond trop bas, valeur = place
			-- libre ; 2 trop étroit) ; mode 2 : en plus les marches trop hautes (3, valeur = hauteur).
			-- Largeur réelle d'un passage étroit (entre ses deux bords, sur l'axe le plus serré) : moins
			-- de 1 stud, c'est une fente entre deux pièces de décor, pas une porte ratée.
			local largeurs: { [number]: number } = {}
			local function largeurPassage(b: number): number
				local l = largeurs[b]
				if l then
					return l
				end
				local c = LC[b]
				local x, z = colX(c), colZ(c)
				l = math.huge
				for _, h in { CORPS_BAS + 0.2, CORPS_HAUT - 0.4 } do
					local o = Vector3.new(x, LY[b] + h, z)
					for _, axe in { Vector3.xAxis, Vector3.zAxis } do
						local w = 0
						for _, s in { 1, -1 } do
							local r = workspace:Raycast(o, axe * (3 * s), rp)
							w += if r then (r.Position - o).Magnitude else 3
						end
						l = math.min(l, w)
					end
				end
				largeurs[b] = l
				return l
			end
			local function passable(b: number): boolean
				return LE[b] ~= 2 or largeurPassage(b) >= 1
			end
			-- Sol où le personnage tient : praticable, ou « étroit » d'après la grille mais assez
			-- large en vrai (porte de 2 studs avec un point de grille mal placé, sol collé à un mur).
			local function debout(b: number): boolean
				local e = LE[b]
				return e == 3 or (e == 2 and largeurPassage(b) >= 1.9)
			end
			local function deplacer(a: number, mode: number, f: (number, number, number) -> ())
				local ya = LY[a]
				local c = LC[a]
				for _, d in DIRS do
					local n = colVoisine(c, d[1], d[2], 1)
					if not n then
						continue
					end
					local bas: number? = nil -- plus haut sol de n à portée de pas (ou plus bas : on descend)
					local monte: number? = nil -- sol juste au-dessus (il faut sauter)
					for b = premier[n], dernier[n] do
						if LY[b] <= ya + MARCHE then
							bas = b
							break
						end
						monte = b
					end
					if bas then
						local e = LE[bas]
						if debout(bas) then
							f(bas, 0, 0)
						elseif mode >= 1 and e >= 1 and passable(bas) then
							f(bas, e, if e == 2 then largeurPassage(bas) else LH[bas])
						end
					end
					-- Sauter demande de la place au-dessus du départ (pas de saut à travers un plafond).
					if monte and LH[a] < LY[monte] - ya + CORPS_HAUT then
						monte = nil
					end
					if monte then
						local dy = LY[monte] - ya
						local e = LE[monte]
						if dy <= SAUT then
							if debout(monte) then
								f(monte, 0, 0)
							elseif mode >= 1 and e >= 1 and passable(monte) then
								f(monte, e, if e == 2 then largeurPassage(monte) else LH[monte])
							end
						elseif mode == 2 and dy <= RELACHE and e >= 1 and passable(monte) then
							f(monte, 3, dy)
						end
					end
					-- Saut par-dessus un trou ou une chute, vers un sol à peu près au même niveau.
					if not bas or LY[bas] < ya - SAUT then
						for k = 2, sautCases do
							local m = colVoisine(c, d[1], d[2], k)
							if not m then
								break
							end
							local bloque, trouve = false, nil
							for b = premier[m], dernier[m] do
								local y = LY[b]
								if y > ya + MARCHE then
									if y < ya + CORPS_HAUT + 2 then
										bloque = true
									end
								else
									if y >= ya - SAUT then
										trouve = b
									end
									break
								end
							end
							if trouve and debout(trouve) then
								f(trouve, 0, 0)
							end
							if bloque or trouve then
								break
							end
						end
					end
				end
			end

			-- Départs : sols sous les SpawnLocation, sinon le bord de la zone (on y entre de l'extérieur).
			local atteint = table.create(nbN, false)
			local file: { number } = {}
			local function ajouter(b: number)
				if not atteint[b] then
					atteint[b] = true
					table.insert(file, b)
				end
			end
			local depart = "spawn"
			for _, s in spawns do
				local _, sb = boiteMonde(s)
				for _, o in { Vector3.zero, Vector3.new(1.5, 0, 0), Vector3.new(-1.5, 0, 0), Vector3.new(0, 0, 1.5), Vector3.new(0, 0, -1.5) } do
					local ix = math.floor((s.Position.X + o.X - x0) / pas)
					local iz = math.floor((s.Position.Z + o.Z - z0) / pas)
					if ix >= 0 and ix < nx and iz >= 0 and iz < nz then
						local c = iz * nx + ix + 1
						for b = premier[c], dernier[c] do
							if LE[b] == 3 and math.abs(LY[b] - sb.Y) <= 0.6 then
								ajouter(b)
							end
						end
					end
				end
			end
			if #file == 0 then
				depart = "bord"
				for c = 1, nbCol do
					local ix, iz = (c - 1) % nx, (c - 1) // nx
					if ix == 0 or iz == 0 or ix == nx - 1 or iz == nz - 1 then
						for b = premier[c], dernier[c] do
							if LE[b] == 3 and (not avecCible or (LY[b] >= cy0 and LY[b] <= cy1)) then
								ajouter(b)
							end
						end
					end
				end
			end
			if #file == 0 then
				-- Construction qui flotte (rien au bord) : on part de sa plus grande zone praticable.
				depart = "zone"
				local vu = table.create(nbN, false)
				local plusGrande: { number } = {}
				for v = 1, nbN do
					if LE[v] == 3 and not vu[v] and (not avecCible or (LY[v] >= cy0 and LY[v] <= cy1)) then
						vu[v] = true
						local l = { v }
						local t = 1
						while t <= #l do
							deplacer(l[t], 0, function(b: number)
								if not vu[b] then
									vu[b] = true
									table.insert(l, b)
								end
							end)
							t += 1
						end
						if #l > #plusGrande then
							plusGrande = l
						end
						if v % 200 == 0 then
							souffler()
						end
					end
				end
				for _, b in plusGrande do
					ajouter(b)
				end
			end
			local tete = 1
			while tete <= #file do
				deplacer(file[tete], 0, ajouter)
				tete += 1
				if tete % 400 == 0 then
					souffler()
				end
			end
			local nbAtteints = #file

			-------------------------------------------------- passages trop étroits / trop bas / marches
			if faire.passages then
				-- Plus court chemin depuis la zone atteinte en comptant les pas presque possibles
				-- (passage trop bas / étroit = 1, marche trop haute = 50) : le chemin passe par la vraie
				-- porte et pas le long des murs (les sols collés à un mur sont « étroits » eux aussi).
				local dist, parent, typ, val = {}, {}, {}, {}
				local seaux: { [number]: { number } } = { [0] = table.clone(file) }
				for _, a in file do
					dist[a] = 0
				end
				local d, dMax, nTraites = 0, 0, 0
				while d <= dMax do
					local seau = seaux[d]
					if seau then
						local k = 1
						while k <= #seau do
							local a = seau[k]
							k += 1
							if dist[a] == d then
								deplacer(a, 2, function(b: number, ca: number, va: number)
									if atteint[b] then
										return
									end
									local nd = d + (if ca == 0 then 0 elseif ca == 3 then 50 else 1)
									if nd <= 400 and (dist[b] == nil or nd < dist[b]) then
										dist[b], parent[b], typ[b], val[b] = nd, a, ca, va
										if nd == d then
											table.insert(seau, b)
										else
											local s2 = seaux[nd]
											if not s2 then
												s2 = {}
												seaux[nd] = s2
											end
											table.insert(s2, b)
											dMax = math.max(dMax, nd)
										end
									end
								end)
								nTraites += 1
								if nTraites % 400 == 0 then
									souffler()
								end
							end
						end
						seaux[d] = nil
					end
					d += 1
				end
				-- Zones praticables non atteintes (reliées par des pas possibles), regroupées par obstacle.
				local comp = table.create(nbN, false)
				local parObstacle: { [number]: any } = {}
				for v = 1, nbN do
					if LE[v] == 3 and not atteint[v] and not comp[v] then
						comp[v] = true
						local liste = { v }
						local t = 1
						local meilleur: number? = nil
						while t <= #liste do
							local a = liste[t]
							t += 1
							if dist[a] and (not meilleur or dist[a] < dist[meilleur]) then
								meilleur = a
							end
							deplacer(a, 0, function(b: number)
								if LE[b] == 3 and not atteint[b] and not comp[b] then
									comp[b] = true
									table.insert(liste, b)
								end
							end)
						end
						-- Obstacle du chemin : la marche trop haute s'il y en a une (la plus haute), sinon
						-- le plafond le plus bas, sinon l'endroit le plus serré du passage étroit.
						local o: number? = nil
						local oType = 0
						if meilleur then
							local etroits = {}
							local x: number? = meilleur
							while x and not atteint[x] do
								local t = typ[x]
								if t == 3 and (oType ~= 3 or val[x] > val[o :: number]) then
									o, oType = x, 3
								elseif t == 1 and oType ~= 3 and (oType ~= 1 or val[x] < val[o :: number]) then
									o, oType = x, 1
								elseif t == 2 then
									table.insert(etroits, x)
								end
								x = parent[x]
							end
							for _, y in etroits do
								if oType == 0 or (oType == 2 and val[y] < val[o :: number]) then
									o, oType = y, 2
								end
							end
							-- Aucun vrai passage serré (2,5 studs ou plus partout) : coin près d'un poteau
							-- ou d'un mur en biais, cause incertaine → pas signalé (vu sur la map City).
							if oType == 2 and val[o :: number] >= 2.5 then
								o, oType = nil, 0
							end
						end
						if o then
							local e = parObstacle[o]
							if not e then
								local m = liste[math.ceil(#liste / 2)]
								e = {
									type = if oType == 1 then "plafond" elseif oType == 2 then "etroit" else "marche",
									valeur = arrondi(val[o], 0.01),
									aire = 0,
									couvert = 0,
									pos = posTexte(Vector3.new(colX(LC[o]), LY[o], colZ(LC[o]))),
									zone = posTexte(Vector3.new(colX(LC[m]), LY[m], colZ(LC[m]))),
									dans = dansCible(colX(LC[o]), LY[o], colZ(LC[o])) and dansCible(colX(LC[m]), LY[m], colZ(LC[m])),
								}
								parObstacle[o] = e
							end
							e.aire += #liste * pas * pas
							for _, l in liste do
								if LH[l] < 40 then
									e.couvert += pas * pas
								end
							end
						end
						if v % 200 == 0 then
							souffler()
						end
					end
				end
				local liste = {}
				for _, e in parObstacle do
					-- Derrière une marche trop haute, seulement une zone couverte (mezzanine, étage) : un
					-- toit ou une estrade à ciel ouvert qu'on n'atteint pas est presque toujours voulu.
					if e.dans and (e.type ~= "marche" or e.couvert * 2 >= e.aire) then
						-- Même obstacle vu sur deux points de grille voisins (une porte) : une seule ligne.
						local deja = nil
						for _, f in liste do
							if f.type == e.type and math.abs(f.pos[1] - e.pos[1]) <= 3 and math.abs(f.pos[2] - e.pos[2]) <= 1 and math.abs(f.pos[3] - e.pos[3]) <= 3 then
								deja = f
								break
							end
						end
						if deja then
							deja.aire += e.aire
							deja.valeur = if e.type == "marche" then math.max(deja.valeur, e.valeur) else math.min(deja.valeur, e.valeur)
						else
							e.dans = nil
							e.couvert = nil
							table.insert(liste, e)
						end
					end
				end
				for i = #liste, 1, -1 do
					local e = liste[i]
					if e.aire < ZONE_MIN then
						table.remove(liste, i)
					else
						e.aire = math.round(e.aire)
					end
				end
				table.sort(liste, function(a, b)
					return a.aire > b.aire
				end)
				for _, e in liste do
					if #passages >= maxListe then
						break
					end
					table.insert(passages, e)
				end
				stats.passagesTotal = #liste
			end

			-------------------------------------------------- trous dans le sol
			if faire.trous then
				-- Colonnes sans aucun sol jusqu'au vide, regroupées ; signalées si le groupe ne touche
				-- pas le bord de la zone (un vrai trou, pas le bord de la map) et borde un sol atteint.
				local vu = table.create(nbCol, false)
				local liste = {}
				for c = 1, nbCol do
					if vide[c] and not vu[c] then
						vu[c] = true
						local groupe = { c }
						local t = 1
						local bord, pres = false, false
						local yBord = -math.huge
						local i0, i1, k0, k1 = math.huge, -math.huge, math.huge, -math.huge
						while t <= #groupe do
							local g = groupe[t]
							t += 1
							local ix, iz = (g - 1) % nx, (g - 1) // nx
							i0, i1, k0, k1 = math.min(i0, ix), math.max(i1, ix), math.min(k0, iz), math.max(k1, iz)
							for _, d in DIRS do
								local n = colVoisine(g, d[1], d[2], 1)
								if not n then
									bord = true
								elseif vide[n] then
									if not vu[n] then
										vu[n] = true
										table.insert(groupe, n)
									end
								else
									for b = premier[n], dernier[n] do
										if atteint[b] then
											pres = true
											yBord = math.max(yBord, LY[b])
										end
									end
								end
							end
						end
						local lx, lz = (i1 - i0 + 1) * pas, (k1 - k0 + 1) * pas
						local x, z = x0 + (i0 + i1 + 1) / 2 * pas, z0 + (k0 + k1 + 1) / 2 * pas
						if not bord and pres and lx >= TROU_MIN and lz >= TROU_MIN and dansCible(x, yBord, z) then
							table.insert(liste, { taille = { lx, lz }, aire = math.round(#groupe * pas * pas * 10) / 10, pos = posTexte(Vector3.new(x, yBord, z)) })
						end
						if c % 200 == 0 then
							souffler()
						end
					end
				end
				table.sort(liste, function(a, b)
					return a.aire > b.aire
				end)
				for _, e in liste do
					if #trous >= maxListe then
						break
					end
					table.insert(trous, e)
				end
				stats.trousTotal = #liste
			end

			-------------------------------------------------- portes et passages bas
			-- Échelle humaine : le personnage mesure environ 5 studs ; une porte ou un couloir de moins
			-- de 7 studs de haut paraît écrasé (et la caméra frotte le linteau). Sols atteints avec
			-- moins de 7 studs libres au-dessus, regroupés ; signalés si le groupe est étroit (6 studs
			-- au plus dans un sens) et serré entre deux bords en son milieu (une porte, un couloir ;
			-- pas une poutre au milieu d'une salle ni un auvent le long d'une façade).
			if faire.portes then
				local PORTE_HAUT = 7
				local function entreDeuxBords(b: number): number?
					local c = LC[b]
					local x, z = colX(c), colZ(c)
					local l: number? = nil
					for _, axe in { Vector3.xAxis, Vector3.zAxis } do
						local largeur, bords = 0, 0
						for _, h in { CORPS_BAS + 0.2, CORPS_HAUT - 0.4 } do
							local o = Vector3.new(x, LY[b] + h, z)
							local wl, nb = 0, 0
							for _, s in { 1, -1 } do
								local r = workspace:Raycast(o, axe * (3 * s), rp)
								if r then
									nb += 1
									wl += (r.Position - o).Magnitude
								end
							end
							if nb == 2 then
								bords += 1
								largeur = math.max(largeur, wl)
							end
						end
						if bords > 0 and (not l or largeur < l) then
							l = largeur
						end
					end
					return l
				end
				local vuP = table.create(nbN, false)
				local liste = {}
				for v = 1, nbN do
					if atteint[v] and LH[v] < PORTE_HAUT and not vuP[v] then
						vuP[v] = true
						local groupe = { v }
						local t = 1
						local hMin = LH[v]
						local i0, i1, k0, k1 = math.huge, -math.huge, math.huge, -math.huge
						local sx, sz = 0, 0
						while t <= #groupe do
							local a = groupe[t]
							t += 1
							local c = LC[a]
							local ix, iz = (c - 1) % nx, (c - 1) // nx
							i0, i1, k0, k1 = math.min(i0, ix), math.max(i1, ix), math.min(k0, iz), math.max(k1, iz)
							sx += colX(c)
							sz += colZ(c)
							hMin = math.min(hMin, LH[a])
							deplacer(a, 0, function(b: number)
								if atteint[b] and LH[b] < PORTE_HAUT and not vuP[b] then
									vuP[b] = true
									table.insert(groupe, b)
								end
							end)
						end
						local lx, lz = (i1 - i0 + 1) * pas, (k1 - k0 + 1) * pas
						if math.min(lx, lz) <= 6 then
							local mx, mz = sx / #groupe, sz / #groupe
							local centre, dMin = groupe[1], math.huge
							for _, a in groupe do
								local dd = (colX(LC[a]) - mx) ^ 2 + (colZ(LC[a]) - mz) ^ 2
								if dd < dMin then
									centre, dMin = a, dd
								end
							end
							local px, py, pz = colX(LC[centre]), LY[centre], colZ(LC[centre])
							local larg = entreDeuxBords(centre)
							if larg and dansCible(px, py, pz) then
								table.insert(liste, {
									hauteur = arrondi(hMin, 0.01),
									largeur = arrondi(larg, 0.01),
									aire = math.round(#groupe * pas * pas * 10) / 10,
									pos = posTexte(Vector3.new(px, py, pz)),
								})
							end
						end
						if v % 200 == 0 then
							souffler()
						end
					end
				end
				table.sort(liste, function(a, b)
					return a.hauteur < b.hauteur
				end)
				for _, e in liste do
					if #portes >= maxListe then
						break
					end
					table.insert(portes, e)
				end
				stats.portesTotal = #liste
			end

			deplacements = {
				pas = pas,
				depart = depart,
				spawns = #spawns,
				praticable = math.round(nbAtteints * pas * pas),
				colonnes = nbCol,
			}
		end
	end

	-------------------------------------------------- escaliers
	-- Pièces de même forme (même parent, même dessus) dont les dessus montent en suite régulière,
	-- chacune touchant la précédente : un escalier. Marches trop hautes ou irrégulières signalées.
	if faire.marches and not coupe then
		local parParent: { [Instance]: { [string]: { any } } } = {}
		for i = 1, nbInternes do
			local p = pieces[i]
			if p.CanCollide and p:IsA("Part") and (p :: Part).Shape == Enum.PartType.Block and p.Parent then
				local cf, s = p.CFrame, p.Size
				local a, b
				if math.abs(cf.YVector.Y) > 0.99 then
					a, b = s.X, s.Z
				elseif math.abs(cf.XVector.Y) > 0.99 then
					a, b = s.Y, s.Z
				elseif math.abs(cf.ZVector.Y) > 0.99 then
					a, b = s.X, s.Y
				end
				if a and b then
					local petit, grand = math.min(a, b), math.max(a, b)
					if petit >= 0.5 and grand >= 1.5 then
						local cle = string.format("%.1f|%.1f", petit, grand)
						local t = parParent[p.Parent :: Instance]
						if not t then
							t = {}
							parParent[p.Parent :: Instance] = t
						end
						t[cle] = t[cle] or {}
						local _, hb = boiteMonde(p)
						table.insert(t[cle], { p = p, y = hb.Y, x = p.Position.X, z = p.Position.Z, grand = grand })
					end
				end
			end
			if i % 2000 == 0 then
				souffler()
			end
		end
		local function mediane(t: { number }): number
			local c = table.clone(t)
			table.sort(c)
			local n = #c
			return if n % 2 == 1 then c[(n + 1) / 2] else (c[n / 2] + c[n / 2 + 1]) / 2
		end
		local liste = {}
		local function analyser(chaine: { any })
			if #chaine < 3 then
				return
			end
			local montees, avances = {}, {}
			for k = 2, #chaine do
				local e, q = chaine[k], chaine[k - 1]
				table.insert(montees, e.y - q.y)
				table.insert(avances, math.sqrt((e.x - q.x) ^ 2 + (e.z - q.z) ^ 2))
			end
			local mr, ma = mediane(montees), mediane(avances)
			local problemes = {}
			local maxR = 0
			for _, r in montees do
				maxR = math.max(maxR, r)
			end
			if maxR > MARCHE + 0.05 then
				table.insert(problemes, "marches jusqu'à " .. nombre(maxR) .. " studs de haut : il faut sauter pour monter (un personnage monte 2,2 studs sans sauter)")
			end
			local irr = {}
			for k, r in montees do
				if math.abs(r - mr) > math.max(0.15, 0.25 * mr) and #irr < 4 then
					table.insert(irr, "marche " .. (k + 1) .. " : " .. string.format("%.2f", r) .. " de haut au lieu de " .. string.format("%.2f", mr))
				end
			end
			for k, d in avances do
				if math.abs(d - ma) > math.max(0.25, 0.25 * ma) and #irr < 4 then
					table.insert(irr, "marche " .. (k + 1) .. " : " .. string.format("%.2f", d) .. " de profondeur au lieu de " .. string.format("%.2f", ma))
				end
			end
			if #irr > 0 then
				table.insert(problemes, "marches irrégulières (" .. table.concat(irr, " ; ") .. ") : le joueur trébuche ou saute sans le vouloir")
			end
			if #problemes > 0 then
				local ps = {}
				for _, e in chaine do
					table.insert(ps, e.p)
				end
				table.insert(liste, {
					nom = nomGroupe(ps, racine),
					marches = #chaine,
					probleme = table.concat(problemes, " ; "),
					pos = posTexte(chaine[1].p.Position),
					p = chaine[1].p,
				})
			end
		end
		for _, groupes in parParent do
			for _, g in groupes do
				if #g >= 3 then
					table.sort(g, function(a, b)
						return a.y < b.y
					end)
					local chaine = { g[1] }
					local dirX, dirZ = 0, 0
					for k = 2, #g do
						local e, q = g[k], chaine[#chaine]
						local r = e.y - q.y
						local dx, dz = e.x - q.x, e.z - q.z
						local d = math.sqrt(dx * dx + dz * dz)
						local lie = r >= 0.1 and r <= 4 and d >= 0.3 and d <= e.grand + 0.3
						if lie and #chaine >= 2 then
							lie = (dx * dirX + dz * dirZ) / d >= 0.9
						end
						if lie then
							table.insert(chaine, e)
							dirX, dirZ = dx / d, dz / d
						else
							analyser(chaine)
							chaine = { e }
							dirX, dirZ = 0, 0
						end
					end
					analyser(chaine)
				end
			end
		end
		for _, e in liste do
			if #marches >= maxListe then
				break
			end
			selectionner(e.p)
			e.p = nil
			table.insert(marches, e)
		end
		stats.marchesTotal = #liste
	end

	-------------------------------------------------------------------- conseils de performance
	-- Suggestions seulement (rien n'est faux) ; seuils pour ne parler que de ce qui compte.
	local perf: any = nil
	if faire.performance and not coupe then
		local function compteur(): any
			return { total = 0, par = {} }
		end
		local function compter(c: any, p: Instance)
			c.total += 1
			local nom = if p.Parent then p.Parent:GetFullName() else p:GetFullName()
			c.par[nom] = (c.par[nom] or 0) + 1
		end
		local function exemples(c: any): { any }
			local t = {}
			for nom, n in c.par do
				table.insert(t, { nom = nom, nombre = n })
			end
			table.sort(t, function(a, b)
				return a.nombre > b.nombre
			end)
			while #t > 3 do
				table.remove(t)
			end
			return t
		end
		local ombres, minuscules, precise, decor, toucher = compteur(), compteur(), compteur(), compteur(), compteur()
		local parModele: { [Instance]: number } = {}
		for i = 1, nbInternes do
			local p = pieces[i]
			local s = p.Size
			local grand = math.max(s.X, s.Y, s.Z)
			if grand < 0.1 then
				compter(minuscules, p)
			elseif p.CastShadow and grand < 1 and visible(p) then
				compter(ombres, p)
			end
			if p:IsA("TriangleMeshPart") then
				local f = (p :: any).CollisionFidelity
				if f == Enum.CollisionFidelity.PreciseConvexDecomposition then
					compter(precise, p)
				elseif not p.CanCollide and f ~= Enum.CollisionFidelity.Box then
					compter(decor, p)
				end
			end
			if not p.CanCollide and p.CanTouch then
				compter(toucher, p)
			end
			local x = p.Parent
			while x and x ~= workspace and x ~= game do
				if x:IsA("Model") then
					parModele[x] = (parModele[x] or 0) + 1
				end
				x = x.Parent
			end
			if i % 1000 == 0 then
				souffler()
			end
		end
		local gros = {}
		for m, n in parModele do
			if n >= 1000 then
				table.insert(gros, { nom = m:GetFullName(), pieces = n })
			end
		end
		table.sort(gros, function(a, b)
			return a.pieces > b.pieces
		end)
		while #gros > 5 do
			table.remove(gros)
		end
		-- Lumières avec ombres : plus de 20 dans un rayon de 60 studs.
		local lumieres = {}
		local nbLumieres = 0
		for i, d in descendants do
			if d:IsA("Light") and (d :: any).Enabled and (d :: any).Shadows and not ignore(d) then
				local par = d.Parent
				local pos: Vector3? = nil
				if par and par:IsA("BasePart") then
					pos = par.Position
				elseif par and par:IsA("Attachment") then
					pos = (par :: Attachment).WorldPosition
				end
				if pos then
					nbLumieres += 1
					table.insert(lumieres, pos)
				end
			end
			if i % 2000 == 0 then
				souffler()
			end
		end
		local zonesLum = {}
		if #lumieres > 20 then
			local R = 60
			local grilleL: { [string]: { number } } = {}
			local function cleL(v: Vector3, dx: number, dy: number, dz: number): string
				return (math.floor(v.X / R) + dx) .. "," .. (math.floor(v.Y / R) + dy) .. "," .. (math.floor(v.Z / R) + dz)
			end
			for k, v in lumieres do
				local c = cleL(v, 0, 0, 0)
				grilleL[c] = grilleL[c] or {}
				table.insert(grilleL[c], k)
			end
			local voisinsL = table.create(#lumieres)
			for k, v in lumieres do
				local l = {}
				for dx = -1, 1 do
					for dy = -1, 1 do
						for dz = -1, 1 do
							for _, m in grilleL[cleL(v, dx, dy, dz)] or {} do
								if (lumieres[m] - v).Magnitude <= R then
									table.insert(l, m)
								end
							end
						end
					end
				end
				voisinsL[k] = l
			end
			local ordre = {}
			for k = 1, #lumieres do
				table.insert(ordre, k)
			end
			table.sort(ordre, function(a, b)
				return #voisinsL[a] > #voisinsL[b]
			end)
			local couverte: { [number]: boolean } = {}
			for _, k in ordre do
				if #voisinsL[k] <= 20 or #zonesLum >= 5 then
					break
				end
				if not couverte[k] then
					for _, m in voisinsL[k] do
						couverte[m] = true
					end
					table.insert(zonesLum, { pos = posTexte(lumieres[k]), nombre = #voisinsL[k] })
				end
			end
		end
		perf = {}
		if ombres.total >= 50 then
			perf.ombres = { total = ombres.total, exemples = exemples(ombres) }
		end
		if minuscules.total >= 1 then
			perf.minuscules = { total = minuscules.total, exemples = exemples(minuscules) }
		end
		if precise.total >= 1 then
			perf.precise = { total = precise.total, exemples = exemples(precise) }
		end
		if decor.total >= 10 then
			perf.decor = { total = decor.total, exemples = exemples(decor) }
		end
		if toucher.total >= 200 then
			perf.toucher = { total = toucher.total, exemples = exemples(toucher) }
		end
		if #gros > 0 then
			perf.gros = gros
		end
		if #zonesLum > 0 then
			perf.lumieres = { zones = zonesLum, total = nbLumieres }
		end
	end

	if commande.selectionner == true and #aSelectionner > 0 then
		pcall(function()
			Selection:Set(aSelectionner)
		end)
	end

	rendre({
		ok = true,
		racine = racine:GetFullName(),
		stats = stats,
		superposees = superposees,
		identiques = identiques,
		flottantes = flottantes,
		articulations = articulations,
		articulationsTotal = articulationsTotal,
		libres = libres,
		apparitions = apparitions,
		doublons = doublons,
		perdues = perdues,
		collisions = collisions,
		passages = passages,
		trous = trous,
		marches = marches,
		portes = portes,
		fentes = fentes,
		deplacements = deplacements,
		perf = perf,
		coupe = coupe,
		selection = if commande.selectionner == true then #aSelectionner else nil,
		duree = os.clock() - debut,
		verifications = quoi,
		ecartMax = ecartMax,
		tolerance = tol,
	})
end

local COMMANDES_LONGUES: { [string]: (any, (any) -> ()) -> () } = {
	code = executerCode,
	playtest = playtest,
	verifier_map = verifierMap,
}

---------------------------------------------------------------------------

local function executer(commande: any): any
	local longue = COMMANDES_LONGUES[commande.type]
	if longue then
		task.spawn(function()
			local ok, err = pcall(longue, commande, function(r: any)
				r.id = commande.id
				poster(ADRESSE_RESULTAT, { session = session, resultats = { r } })
			end)
			if not ok then
				poster(ADRESSE_RESULTAT, { session = session, resultats = { { id = commande.id, ok = false, erreurs = { tostring(err) } } } })
			end
		end)
		return nil -- le résultat part à part
	end
	if commande.type == "arbre" then
		return arbre(commande)
	end
	if commande.type == "logs" then
		return logs(commande)
	end
	if commande.type == "capture" then
		return capture(commande)
	end
	if commande.type == "synchro" then
		local r = synchroniser(commande)
		local total = r.crees + r.modifies + r.supprimes
		if r.conflit then
			derniereSynchro = "Code d'un autre projet dans cette place :\nrien n'a été touché (voir Lupo)."
		elseif #r.erreurs > 0 then
			derniereSynchro = "Synchro : " .. #r.erreurs .. " erreur(s)"
		elseif total > 0 or commande.complet then
			derniereSynchro = "Code synchronisé à " .. os.date("%H:%M:%S")
		end
		return r
	end
	return { id = commande.id, ok = false, erreurs = { "Commande inconnue : " .. tostring(commande.type) } }
end

---------------------------------------------------------------------------

local function demander(resultats: { any }): (any, string?)
	local function corps(r: { any }): string
		return HttpService:JSONEncode({
			session = session,
			version = VERSION,
			placeId = tostring(game.PlaceId),
			gameId = tostring(game.GameId),
			nom = game.Name,
			resultats = r,
			manuels = table.move(dernierRapport, 1, math.min(#dernierRapport, 50), 1, {}),
			manuelsTotal = #dernierRapport,
		})
	end
	-- Un résultat qui ne passe pas en JSON (valeur étrange) ne doit pas bloquer la connexion.
	local okJ, texteCorps = pcall(corps, resultats)
	if not okJ then
		local vides = {}
		for _, r in resultats do
			table.insert(vides, { id = r.id, ok = false, erreurs = { "Résultat illisible : " .. tostring(texteCorps) } })
		end
		texteCorps = corps(vides)
	end
	local donnees, probleme = appeler(ADRESSE, texteCorps)
	if probleme or not donnees then
		return nil, probleme or "erreur"
	end
	return donnees, nil
end

local connecte = false

local function texteConnecte(): (string, Color3)
	local t = "Connecté à Lupo"
	if derniereSynchro ~= "" then
		t ..= "\n" .. derniereSynchro
	end
	if nombreManuels > 0 then
		return t .. "\n⚠ " .. nombreManuels .. " changement(s) à la main dans le code de Lupo (voir la sortie)", ORANGE
	end
	return t, VERT
end

majPanneau = function()
	if connecte then
		afficher(texteConnecte())
	end
end

task.spawn(function()
	local resultats = {}
	while actif do
		local donnees, probleme = demander(resultats)
		resultats = {}
		if not actif then
			break
		end
		if donnees then
			if donnees.version ~= VERSION then
				connecte = false
				afficher("Lupo a été mis à jour.\nRedémarre Studio pour charger le nouveau plugin.", ORANGE)
			else
				connecte = true
				for _, commande in (donnees.commandes or {}) :: { any } do
					local ok, r = pcall(executer, commande)
					if not ok then
						table.insert(resultats, { id = commande.id, ok = false, erreurs = { tostring(r) } })
					elseif r ~= nil then
						table.insert(resultats, r)
					end
				end
				afficher(texteConnecte())
			end
		elseif probleme == "inconnu" then
			-- Quelqu'un répond sur le port de Lupo sans connaître le jeton : on n'exécute rien.
			connecte = false
			afficher("Un programme inconnu répond à la place de Lupo :\naucun ordre n'est exécuté.\n(Lupo vient d'être réinstallé ? Redémarre Studio.)", ORANGE)
			task.wait(3)
		elseif probleme == "refus" then
			connecte = false
			afficher("Studio bloque la connexion à Lupo :\n" .. string.sub(refusStudio, 1, 120), ORANGE)
			task.wait(3)
		else
			connecte = false
			afficher("Lupo n'est pas ouvert.\nLa connexion se fera toute seule.", GRIS)
			task.wait(3)
		end
	end
end)

plugin.Unloading:Connect(function()
	actif = false
	retirerMarque()
	oublierTout()
end)
