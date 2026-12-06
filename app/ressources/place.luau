-- Lancé par Lupo avec Lune (outils/lune.exe). Sépare la map (faite dans Studio) du code (fichiers du projet).
--
--   lune run place.luau extraire  <place.rbxl> <code.rbxl> <ops.json> <carte.rbxl>
--     place Roblox téléchargée → carte.rbxl = la même place SANS le code géré par Rojo.
--   lune run place.luau assembler <carte.rbxl> <code.rbxl> <ops.json> <sortie.rbxl>
--     carte.rbxl + code actuel du projet → place complète, prête à envoyer sur Roblox.
--
-- code.rbxl = `rojo build default.project.json` (le code seul).
-- ops.json  = parties du jeu gérées par le code, calculées par Lupo depuis default.project.json :
--   [{ "chemin": ["ReplicatedStorage", "TS"], "mode": "remplacer" }            -- l'objet entier vient du code
--    { "chemin": ["ServerScriptService"], "mode": "enfants", "garder": true }] -- les enfants viennent du code
-- Imprime une ligne « RESULTAT {json} » ou « ERREUR message ».

local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")

local mode, entree, fichierCode, fichierOps, sortie = process.args[1], process.args[2], process.args[3], process.args[4], process.args[5]

local function lirePlace(f: string)
	local contenu = fs.readFile(f)
	return roblox.deserializePlace(contenu)
end

local ok, err = pcall(function()
	local jeu = lirePlace(entree)
	local code = lirePlace(fichierCode)
	local ops = serde.decode("json", fs.readFile(fichierOps))

	-- Trouve l'objet `chemin` dans `racine`. `modele` (même chemin dans le code) sert à créer ce qui manque.
	local function trouver(racine, chemin, modele, creer: boolean)
		local courant = racine
		local courantModele = modele
		for i, nom in chemin do
			local suivantModele = courantModele and courantModele:FindFirstChild(nom)
			local suivant = courant:FindFirstChild(nom)
			if not suivant and i == 1 and suivantModele then
				local okService, service = pcall(function()
					return racine:GetService(suivantModele.ClassName)
				end)
				if okService then
					suivant = service
				end
			end
			if not suivant then
				if not creer or not suivantModele then
					return nil
				end
				suivant = suivantModele:Clone()
				for _, enfant in suivant:GetChildren() do
					enfant:Destroy()
				end
				suivant.Parent = courant
			end
			courant = suivant
			courantModele = suivantModele
		end
		return courant
	end

	local function retirerNommes(parent, nom: string)
		for _, enfant in parent:GetChildren() do
			if enfant.Name == nom then
				enfant:Destroy()
			end
		end
	end

	local retires, ajoutes = 0, 0
	for _, op in ops do
		local chemin = op.chemin
		local dansCode = trouver(code, chemin, nil, false)
		if op.mode == "enfants" then
			local cible = trouver(jeu, chemin, code, mode == "assembler")
			if cible then
				if op.garder then
					if dansCode then
						for _, enfant in dansCode:GetChildren() do
							retirerNommes(cible, enfant.Name)
						end
					end
				else
					for _, enfant in cible:GetChildren() do
						enfant:Destroy()
						retires += 1
					end
				end
				if mode == "assembler" and dansCode then
					for _, enfant in dansCode:GetChildren() do
						enfant:Clone().Parent = cible
						ajoutes += 1
					end
				end
			end
		else
			local parentChemin = table.clone(chemin)
			local nom = table.remove(parentChemin)
			local parent = if #parentChemin == 0 then jeu else trouver(jeu, parentChemin, code, mode == "assembler")
			if parent then
				retirerNommes(parent, nom)
				retires += 1
				if mode == "assembler" and dansCode then
					dansCode:Clone().Parent = parent
					ajoutes += 1
				end
			end
		end
	end

	-- Ce qui reste de la map, service par service (pour l'afficher).
	local services = {}
	local total = 0
	for _, service in jeu:GetChildren() do
		local n = #service:GetDescendants()
		if n > 0 then
			services[service.Name] = n
			total += n
		end
	end

	fs.writeFile(sortie, roblox.serializePlace(jeu))
	print("RESULTAT " .. serde.encode("json", { services = services, total = total, ajoutes = ajoutes }))
end)

if not ok then
	print("ERREUR " .. tostring(err))
	process.exit(1)
end
