-- AnimLupo : joue dans le jeu les animations « LupoClips » de l'aperçu de Lupo (même moteur, mêmes formules).
-- Généré par Lupo depuis son moteur d'animation : NE PAS MODIFIER À LA MAIN (une nouvelle copie remplace l'ancienne).
-- Côté CLIENT, une fois l'écran dans PlayerGui :
--   TypeScript : import { brancherAnimations } from "shared/AnimLupo"; brancherAnimations(ecran);
--   Luau       : require(ReplicatedStorage.AnimLupo).brancherAnimations(ecran)
-- Renvoie une fonction qui arrête les animations. Les erreurs de format s'affichent dans la sortie (warn).
-- Compiled with roblox-ts v3.0.0
-- AnimLupo : joue dans le jeu les animations « LupoClips » de l'aperçu de Lupo (même moteur, mêmes formules).
-- Généré par Lupo depuis son moteur d'animation : NE PAS MODIFIER À LA MAIN (une nouvelle copie remplace l'ancienne).
-- Côté CLIENT, une fois l'écran dans PlayerGui :
--   TypeScript : import { brancherAnimations } from "shared/AnimLupo"; brancherAnimations(ecran);
--   Luau       : require(ReplicatedStorage.AnimLupo).brancherAnimations(ecran)
-- Renvoie une fonction qui arrête les animations. Les erreurs de format s'affichent dans la sortie (warn).
-- Moteur d'animation d'interface de Lupo : UNE seule source pour l'aperçu (canvas) et le jeu (roblox-ts → Luau).
-- Une animation est une fonction pure du temps : on peut la jouer, la rejouer, la figer à n'importe quel instant.
--
-- ⚠ Ce fichier est compilé par roblox-ts (outils/generer-anim.mjs) : pas de Math, typeof, .length, Array.isArray,
-- Object.keys, Map / Set, spread, null, ni d'import. Les maths et les tests de type viennent de `L` (fourni par chaque côté).
--
-- Format (attribut « LupoClips » d'un objet de l'écran, texte JSON) : liste de clips
--   { "quand": "ouverture" | "boucle" | "survol" | "clic",
--     "delai": 0, "repete": 0 (-1 = sans fin ; « boucle » = -1 par défaut), "allerRetour": false, "pause": 0,
--     "pistes": [ { "cible": "." | "Icone" | "Menu/Bouton" | "Boutons/*", "prop": "Rotation" | "UIScale.Scale" | …,
--                   "cles": [[temps, valeur], [temps, valeur, "Quad.Out"], …], "ajout": false, "decalage": 0,
--                   "parLettre": false (texte découpé en lettres, une cible par lettre),
--                   "format": "milliers" (prop « Compteur » seulement), "prefixe": "", "suffixe": "" } ] }
local STYLES_EASE = { "Linear", "Sine", "Quad", "Cubic", "Quart", "Quint", "Exponential", "Circular", "Back", "Bounce", "Elastic" }
local DIRECTIONS_EASE = { "In", "Out", "InOut" }
local QUAND = { "ouverture", "boucle", "survol", "clic" }
local FORMATS = { "entier", "milliers", "court" }
local function creerMoteur(L)
	local LINEAIRE = {
		style = "Linear",
		direction = "Out",
		freq = 0,
		amort = 1,
	}
	local DEFAUT = {
		style = "Quad",
		direction = "Out",
		freq = 0,
		amort = 1,
	}
	-- ---------- Courbes (comme TweenService:GetValue, vérifié dans Studio : écart < 1e-4) ----------
	local C1 = 1.70158
	local C3 = C1 + 1
	-- Elastic de Roblox : période 0,3 / 0,975 (= 4/13), décalage = période / 4 (mesuré sur TweenService:GetValue dans Studio,
	-- écart < 1e-6 ; la période 0,3 d’easings.net s’écartait de 0,025).
	local PERIODE_ELASTIQUE = 0.3 / 0.975
	local rebondSortie = function(x)
		local n1 = 7.5625
		local d1 = 2.75
		if x < 1 / d1 then
			return n1 * x * x
		end
		if x < 2 / d1 then
			local y = x - 1.5 / d1
			return n1 * y * y + 0.75
		end
		if x < 2.5 / d1 then
			local y = x - 2.25 / d1
			return n1 * y * y + 0.9375
		end
		local y = x - 2.625 / d1
		return n1 * y * y + 0.984375
	end
	--* Courbe « In » d'un style, x entre 0 et 1. 
	local entree = function(style, x)
		if style == "Sine" then
			return 1 - L.cos((x * L.pi) / 2)
		end
		if style == "Quad" then
			return x * x
		end
		if style == "Cubic" then
			return x * x * x
		end
		if style == "Quart" then
			return x * x * x * x
		end
		if style == "Quint" then
			return x * x * x * x * x
		end
		if style == "Exponential" then
			return if x <= 0 then 0 else L.pow(2, 10 * x - 10)
		end
		if style == "Circular" then
			return 1 - L.sqrt(L.abs(1 - x * x))
		end
		if style == "Back" then
			return C3 * x * x * x - C1 * x * x
		end
		if style == "Bounce" then
			return 1 - rebondSortie(1 - x)
		end
		if style == "Elastic" then
			if x <= 0 then
				return 0
			end
			if x >= 1 then
				return 1
			end
			return -L.pow(2, 10 * x - 10) * L.sin(((x - 1 - PERIODE_ELASTIQUE / 4) * 2 * L.pi) / PERIODE_ELASTIQUE)
		end
		return x
	end
	--* Ressort amorti (solution exacte) : avancement de 0 à 1 après `s` secondes. 
	local ressort = function(freq, amort, s)
		local w = 2 * L.pi * freq
		local z = amort
		if z < 1 then
			local a = w * L.sqrt(1 - z * z)
			return 1 - L.exp(-z * w * s) * (L.cos(a * s) + ((z * w) / a) * L.sin(a * s))
		end
		if z == 1 then
			return 1 - (1 + w * s) * L.exp(-w * s)
		end
		local r = w * L.sqrt(z * z - 1)
		local z1 = -z * w + r
		local z2 = -z * w - r
		local c1 = -z2 / (z1 - z2)
		return 1 - (c1 * L.exp(z1 * s) + (1 - c1) * L.exp(z2 * s))
	end
	--* Avancement 0..1 d'un segment : `x` = part du segment, `s` = secondes écoulées dans le segment. 
	local courbe = function(e, x, s)
		if e.style == "Ressort" then
			return ressort(e.freq, e.amort, s)
		end
		if e.style == "Constant" then
			return if x >= 1 then 1 else 0
		end
		if e.style == "Linear" then
			return x
		end
		if e.direction == "In" then
			return entree(e.style, x)
		end
		if e.direction == "Out" then
			return 1 - entree(e.style, 1 - x)
		end
		return if x < 0.5 then entree(e.style, 2 * x) / 2 else 1 - entree(e.style, 2 - 2 * x) / 2
	end
	-- ---------- Lecture et vérification du JSON ----------
	-- v === v écarte NaN (roblox-ts n'a pas Number.isNaN).
	-- biome-ignore lint/suspicious/noSelfCompare: test de NaN
	local nombreOu = function(v, d)
		return if L.estNombre(v) and v == v then v else d
	end
	--* « Quad.Out », « Bounce » (= Out), « Linear », « Constant » ou ["Ressort", fréquence, amortissement]. 
	local lireEase = function(v, erreurs, ou)
		if v == nil then
			return DEFAUT
		end
		if L.estTableau(v) then
			if L.taille(v) >= 1 and v[1] == "Ressort" then
				local freq = nombreOu(v[2], 4)
				local amort = nombreOu(v[3], 0.5)
				if freq <= 0 or amort <= 0 then
					local _erreurs = erreurs
					local _arg0 = ou .. ' : ressort ["Ressort", fréquence > 0, amortissement > 0].'
					table.insert(_erreurs, _arg0)
				end
				return {
					style = "Ressort",
					direction = "Out",
					freq = if freq > 0 then freq else 4,
					amort = if amort > 0 then amort else 0.5,
				}
			end
			local _erreurs = erreurs
			local _arg0 = ou .. ' : courbe inconnue (tableau) ; seul ["Ressort", fréquence, amortissement] est un tableau.'
			table.insert(_erreurs, _arg0)
			return DEFAUT
		end
		if not L.estTexte(v) then
			local _erreurs = erreurs
			local _arg0 = ou .. " : la courbe doit être un texte comme « Quad.Out »."
			table.insert(_erreurs, _arg0)
			return DEFAUT
		end
		if v == "Linear" then
			return LINEAIRE
		end
		if v == "Constant" then
			return {
				style = "Constant",
				direction = "Out",
				freq = 0,
				amort = 1,
			}
		end
		for _, s in STYLES_EASE do
			if v == s then
				return {
					style = s,
					direction = "Out",
					freq = 0,
					amort = 1,
				}
			end
			for _1, d in DIRECTIONS_EASE do
				if v == s .. "." .. d then
					return {
						style = s,
						direction = d,
						freq = 0,
						amort = 1,
					}
				end
			end
		end
		local _erreurs = erreurs
		local _arg0 = ou .. " : courbe « " .. v .. " » inconnue (ex. Linear, Sine.InOut, Quad.Out, Back.Out, Bounce.Out, Elastic.Out, Constant)."
		table.insert(_erreurs, _arg0)
		return DEFAUT
	end
	--* Nombre, tableau de nombres ou tableau de tableaux (UDim2 [[0,10],[0.5,0]]) → nombres à plat. 
	local aPlat = function(v)
		if L.estNombre(v) then
			return { v }
		end
		if not L.estTableau(v) then
			return nil
		end
		local sortie = {}
		for _, x in v do
			if L.estNombre(x) then
				table.insert(sortie, x)
			elseif L.estTableau(x) then
				for _1, y in x do
					if not L.estNombre(y) then
						return nil
					end
					table.insert(sortie, y)
				end
			else
				return nil
			end
		end
		return sortie
	end
	local lirePiste = function(o, ou, erreurs)
		if not L.estObjet(o) then
			local _erreurs = erreurs
			local _arg0 = ou .. " : une piste est un objet { cible, prop, cles }."
			table.insert(_erreurs, _arg0)
			return nil
		end
		local cible = if L.estTexte(o.cible) then o.cible else "."
		local prop = o.prop
		if not L.estTexte(prop) or prop == "" then
			local _erreurs = erreurs
			local _arg0 = ou .. " : « prop » manque (ex. « Rotation », « UIScale.Scale », « UIGradient.Offset »)."
			table.insert(_erreurs, _arg0)
			return nil
		end
		local lieu = ou .. " (" .. prop .. ")"
		if not L.estTableau(o.cles) or L.taille(o.cles) < 2 then
			local _erreurs = erreurs
			local _arg0 = lieu .. " : « cles » doit avoir au moins 2 clés [temps, valeur]."
			table.insert(_erreurs, _arg0)
			return nil
		end
		local cles = {}
		local taille = -1
		local avant = -1
		for _, c in o.cles do
			if not L.estTableau(c) or L.taille(c) < 2 or not L.estNombre(c[1]) then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : chaque clé est [temps, valeur] ou [temps, valeur, courbe]."
				table.insert(_erreurs, _arg0)
				return nil
			end
			local t = c[1]
			if t < 0 or t < avant then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : les temps des clés doivent être positifs et croissants."
				table.insert(_erreurs, _arg0)
				return nil
			end
			avant = t
			local v = aPlat(c[2])
			local n = if v then L.taille(v) else 0
			if taille == -1 then
				taille = n
			elseif n ~= taille then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : toutes les clés doivent avoir le même genre de valeur (même nombre de composantes)."
				table.insert(_erreurs, _arg0)
				return nil
			end
			if not v and not L.estTexte(c[2]) and not L.estBooleen(c[2]) then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : valeur non reconnue (nombre, tableau de nombres, texte ou booléen)."
				table.insert(_erreurs, _arg0)
				return nil
			end
			local _arg0 = {
				t = t,
				v = v,
				brut = c[2],
				ease = lireEase(c[3], erreurs, lieu),
			}
			table.insert(cles, _arg0)
		end
		local format = if L.estTexte(o.format) then o.format else "entier"
		if prop == "Compteur" then
			local connu = false
			for _, f in FORMATS do
				if f == format then
					connu = true
				end
			end
			if not connu then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : format « " .. format .. " » inconnu (entier, milliers, court)."
				table.insert(_erreurs, _arg0)
			end
			if taille ~= 1 then
				local _erreurs = erreurs
				local _arg0 = lieu .. " : un compteur anime un seul nombre."
				table.insert(_erreurs, _arg0)
			end
		end
		local decalage = nombreOu(o.decalage, 0)
		return {
			cible = cible,
			prop = prop,
			cles = cles,
			ajout = o.ajout == true,
			decalage = if decalage > 0 then decalage else 0,
			parLettre = o.parLettre == true,
			format = format,
			prefixe = if L.estTexte(o.prefixe) then o.prefixe else "",
			suffixe = if L.estTexte(o.suffixe) then o.suffixe else "",
		}
	end
	--* Lit et vérifie les clips d'un attribut LupoClips (déjà décodé du JSON). 
	local compiler = function(json, ou)
		local erreurs = {}
		local clips = {}
		local liste = json
		if L.estObjet(json) then
			liste = if L.estTableau(json.clips) then json.clips else { json }
		end
		if not L.estTableau(liste) then
			local _arg0 = ou .. " : LupoClips doit être une liste de clips."
			table.insert(erreurs, _arg0)
			return {
				clips = clips,
				erreurs = erreurs,
			}
		end
		local i = 0
		for _, o in liste do
			i += 1
			local lieu = ou .. " clip " .. L.enTexte(i)
			if not L.estObjet(o) then
				local _arg0 = lieu .. " : un clip est un objet { quand, pistes }."
				table.insert(erreurs, _arg0)
				continue
			end
			local quand = if L.estTexte(o.quand) then o.quand else "ouverture"
			local connu = false
			for _1, q in QUAND do
				if q == quand then
					connu = true
				end
			end
			if not connu then
				local _arg0 = lieu .. " : « quand » = ouverture, boucle, survol ou clic (pas « " .. quand .. " »)."
				table.insert(erreurs, _arg0)
			end
			local pistes = {}
			if not L.estTableau(o.pistes) or L.taille(o.pistes) == 0 then
				local _arg0 = lieu .. " : « pistes » manque."
				table.insert(erreurs, _arg0)
			else
				local j = 0
				for _1, p in o.pistes do
					j += 1
					local lu = lirePiste(p, lieu .. " piste " .. L.enTexte(j), erreurs)
					if lu then
						table.insert(pistes, lu)
					end
				end
			end
			local duree = 0
			for _1, p in pistes do
				local der = p.cles[L.taille(p.cles)].t
				if der > duree then
					duree = der
				end
			end
			local repete = L.floor(nombreOu(o.repete, if quand == "boucle" then -1 else 0))
			local _arg0 = {
				nom = if L.estTexte(o.nom) then o.nom else "clip " .. L.enTexte(i),
				quand = quand,
				delai = if nombreOu(o.delai, 0) > 0 then nombreOu(o.delai, 0) else 0,
				repete = if repete < 0 then -1 else repete,
				allerRetour = o.allerRetour == true,
				pause = if nombreOu(o.pause, 0) > 0 then nombreOu(o.pause, 0) else 0,
				duree = duree,
				pistes = pistes,
			}
			table.insert(clips, _arg0)
		end
		return {
			clips = clips,
			erreurs = erreurs,
		}
	end
	-- ---------- Temps ----------
	--* Temps dans le cycle (0..durée) au temps `t` depuis le départ du clip ; tient compte du délai, des répétitions, de l'aller-retour. 
	local tempsCycle = function(c, t)
		local tc = t - c.delai
		if tc <= 0 or c.duree <= 0 then
			return 0
		end
		local cycle = c.duree + c.pause
		local n = L.floor(tc / cycle)
		local u = tc - n * cycle
		if c.repete >= 0 and n > c.repete then
			n = c.repete
			u = c.duree
		end
		if u > c.duree then
			u = c.duree
		end
		if c.allerRetour and n - 2 * L.floor(n / 2) == 1 then
			u = c.duree - u
		end
		return u
	end
	--* Durée totale (délai compris, décalage des cibles compris) ; -1 = sans fin. 
	local dureeTotale = function(c, nbCibles)
		if c.repete < 0 then
			return -1
		end
		local decalage = 0
		for _, p in c.pistes do
			local d = p.decalage * (if nbCibles > 1 then nbCibles - 1 else 0)
			if d > decalage then
				decalage = d
			end
		end
		return c.delai + (c.repete + 1) * c.duree + c.repete * c.pause + decalage
	end
	-- ---------- Valeurs ----------
	local formaterCompteur = function(v, format)
		local n = L.floor(v + 1e-9)
		local signe = if n < 0 then "-" else ""
		local a = if n < 0 then -n else n
		if format == "court" and a >= 1000 then
			local unites = { "K", "M", "B", "T" }
			local x = a / 1000
			local i = 0
			while x >= 1000 and i < 3 do
				x /= 1000
				i += 1
			end
			local dixiemes = L.floor(x * 10 + 1e-9)
			local entier = L.floor(dixiemes / 10)
			local reste = dixiemes - entier * 10
			return signe .. L.enTexte(entier) .. (if reste > 0 and entier < 100 then "." .. L.enTexte(reste) else "") .. unites[i + 1]
		end
		if format == "milliers" or format == "court" then
			local texte = ""
			local x = a
			while x >= 1000 do
				local g = x - L.floor(x / 1000) * 1000
				x = L.floor(x / 1000)
				texte = "," .. (if g < 10 then "00" elseif g < 100 then "0" else "") .. L.enTexte(g) .. texte
			end
			return signe .. L.enTexte(x) .. texte
		end
		return signe .. L.enTexte(a)
	end
	--* Valeur d'une piste au temps `u` du cycle. 
	local valeurA = function(p, u)
		local cles = p.cles
		local n = L.taille(cles)
		local i = 0
		while i < n - 1 and cles[i + 2].t <= u do
			i += 1
		end
		local a = cles[i + 1]
		local nombres = a.v
		local brut = a.brut
		if i < n - 1 and u > a.t then
			local b = cles[i + 2]
			local duree = b.t - a.t
			local x = if duree > 0 then (u - a.t) / duree else 1
			local k = courbe(b.ease, x, u - a.t)
			if a.v and b.v then
				local sortie = {}
				do
					local j = 0
					local _shouldIncrement = false
					while true do
						if _shouldIncrement then
							j += 1
						else
							_shouldIncrement = true
						end
						if not (j < L.taille(a.v)) then
							break
						end
						local _arg0 = a.v[j + 1] + (b.v[j + 1] - a.v[j + 1]) * k
						table.insert(sortie, _arg0)
					end
				end
				nombres = sortie
			elseif x >= 1 then
				brut = b.brut
			end
		end
		if p.prop == "Compteur" and nombres then
			return {
				prop = "Text",
				nombres = nil,
				brut = p.prefixe .. formaterCompteur(nombres[1], p.format) .. p.suffixe,
				ajout = false,
			}
		end
		if p.prop == "MaxVisibleGraphemes" and nombres then
			return {
				prop = p.prop,
				nombres = { L.floor(nombres[1] + 1e-9) },
				brut = brut,
				ajout = p.ajout,
			}
		end
		return {
			prop = p.prop,
			nombres = nombres,
			brut = brut,
			ajout = p.ajout,
		}
	end
	--* Valeur d'une piste pour la cible n° `index` (décalage en cascade), `t` = secondes depuis le départ du clip. 
	local valeurPiste = function(c, p, t, index)
		return valeurA(p, tempsCycle(c, t - p.decalage * index))
	end
	-- ---------- Lecture (déclencheurs) ----------
	local nouvelleLecture = function()
		return {
			t = 0,
			sens = 1,
			actif = false,
		}
	end
	--* Événement reçu par un clip : « montre » (objet visible), « entre » / « sort » (survol), « clic ». 
	local evenement = function(c, l, ev)
		if ev == "montre" and (c.quand == "ouverture" or c.quand == "boucle") then
			l.t = 0
			l.sens = 1
			l.actif = true
		elseif ev == "entre" and c.quand == "survol" then
			l.sens = 1
			l.actif = true
		elseif ev == "sort" and c.quand == "survol" then
			l.sens = -1
			l.actif = true
		elseif ev == "clic" and c.quand == "clic" then
			l.t = 0
			l.sens = 1
			l.actif = true
		end
	end
	--* Avance une lecture de `dt` secondes ; renvoie true si elle a bougé (il faut reposer les valeurs). 
	local avancer = function(c, l, dt, nbCibles)
		if not l.actif then
			return false
		end
		local fin = dureeTotale(c, nbCibles)
		l.t += dt * l.sens
		if l.sens < 0 and l.t <= 0 then
			l.t = 0
			l.actif = false
		elseif l.sens > 0 and fin >= 0 and l.t >= fin then
			l.t = fin
			l.actif = false
		elseif l.sens < 0 and fin >= 0 and l.t > fin then
			l.t = fin
		end
		return true
	end
	return {
		compiler = compiler,
		courbe = courbe,
		lireEase = lireEase,
		tempsCycle = tempsCycle,
		dureeTotale = dureeTotale,
		valeurA = valeurA,
		valeurPiste = valeurPiste,
		formaterCompteur = formaterCompteur,
		nouvelleLecture = nouvelleLecture,
		evenement = evenement,
		avancer = avancer,
	}
end
-- Côté jeu du moteur d'animation : lit les attributs « LupoClips » d'un écran et joue les clips sur les vraies instances.
-- Ce fichier est collé APRÈS src/shared/moteurAnim.ts par generer.mjs (l'import ci-dessous est retiré à ce moment-là).
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local TextService = game:GetService("TextService")
local estTableauLua = function(v)
	local _v = v
	if not (type(_v) == "table") then
		return false
	end
	if v[1] ~= nil then
		return true
	end
	for _ in pairs(v) do
		return false
	end
	return true
end
local LUA = {
	sin = math.sin,
	cos = math.cos,
	sqrt = math.sqrt,
	exp = math.exp,
	pow = function(a, b)
		return a ^ b
	end,
	floor = math.floor,
	abs = math.abs,
	pi = math.pi,
	estNombre = function(v)
		local _v = v
		return type(_v) == "number"
	end,
	estTexte = function(v)
		local _v = v
		return type(_v) == "string"
	end,
	estBooleen = function(v)
		local _v = v
		return type(_v) == "boolean"
	end,
	estTableau = estTableauLua,
	estObjet = function(v)
		local _v = v
		local _condition = type(_v) == "table"
		if _condition then
			_condition = not estTableauLua(v)
		end
		return _condition
	end,
	taille = function(t)
		return #t
	end,
	enTexte = function(n)
		return tostring(n)
	end,
}
local MOTEUR = creerMoteur(LUA)
--* Cibles d'une piste : « . » = l'objet lui-même, « A/B », « Boutons/* » = tous les objets d'interface de Boutons. 
local function trouverCibles(porteur, chemin)
	local courants = { porteur }
	for _, morceau in string.split(chemin, "/") do
		if morceau == "" or morceau == "." then
			continue
		end
		local suivants = {}
		for _1, c in courants do
			if morceau == "*" then
				local _exp = c:GetChildren()
				-- ▼ ReadonlyArray.filter ▼
				local _newValue = {}
				local _callback = function(e)
					return e:IsA("GuiObject")
				end
				local _length = 0
				for _k, _v in _exp do
					if _callback(_v, _k - 1, _exp) == true then
						_length += 1
						_newValue[_length] = _v
					end
				end
				-- ▲ ReadonlyArray.filter ▲
				local enfants = _newValue
				table.sort(enfants, function(a, b)
					local la = a.LayoutOrder
					local lb = b.LayoutOrder
					return if la ~= lb then la < lb else a.Name < b.Name
				end)
				for _2, e in enfants do
					table.insert(suivants, e)
				end
			else
				local e = c:FindFirstChild(morceau)
				if e then
					table.insert(suivants, e)
				end
			end
		end
		courants = suivants
	end
	return courants
end
--* UIStroke en mode Contextual (contour des lettres). 
local contourDuTexte = function(e)
	return e:IsA("UIStroke") and e.ApplyStrokeMode == Enum.ApplyStrokeMode.Contextual
end
--[[
	*
	 * Pistes parLettre : découpe le texte en une étiquette par lettre (même police, taille, couleurs), placée au début mesuré
	 * du texte (TextService : crénage gardé) selon l'alignement ; contour et dégradé recopiés ; le texte d'origine est caché.
	 * Même calcul que l'aperçu de Lupo (animEcran.ts). Une seule fois par texte.
	 
]]
local function decouperLettres(t, ou)
	if not t:IsA("TextLabel") and not t:IsA("TextButton") then
		warn(`AnimLupo : {ou} : parLettre demande un TextLabel ou un TextButton.`)
		return {}
	end
	local deja = {}
	for _, c in t:GetChildren() do
		local _arg0 = c:GetAttribute("LupoLettre")
		if type(_arg0) == "number" then
			table.insert(deja, c)
		end
	end
	if #deja > 0 then
		table.sort(deja, function(a, b)
			return (a:GetAttribute("LupoLettre")) < (b:GetAttribute("LupoLettre"))
		end)
		return deja
	end
	if t.TextScaled then
		warn(`AnimLupo : {ou} : « {t.Name} » a TextScaled ; mets une taille fixe (TextSize) pour animer lettre par lettre.`)
		return {}
	end
	local lettres = {}
	for a, b in utf8.graphemes(t.Text) do
		local _arg0 = string.sub(t.Text, a, b)
		table.insert(lettres, _arg0)
	end
	if #lettres == 0 then
		return {}
	end
	-- Texte d'origine caché tout de suite (la mesure peut prendre quelques images) : pas de flash du texte entier.
	local transparence = t.TextTransparency
	t.TextTransparency = 1
	-- Écran tout juste créé : pas encore mis en page (TextBounds = 0) → une image plus tard.
	if t.TextBounds.X <= 0 then
		RunService.RenderStepped:Wait()
	end
	local largeurReelle = t.TextBounds.X
	local _exp = t:GetChildren()
	-- ▼ ReadonlyArray.filter ▼
	local _newValue = {}
	local _callback = function(e)
		return contourDuTexte(e) or e:IsA("UIGradient")
	end
	local _length = 0
	for _k, _v in _exp do
		if _callback(_v, _k - 1, _exp) == true then
			_length += 1
			_newValue[_length] = _v
		end
	end
	-- ▲ ReadonlyArray.filter ▲
	local recopies = _newValue
	for _, e in t:GetChildren() do
		if contourDuTexte(e) then
			e.Enabled = false
		end
	end
	local params = Instance.new("GetTextBoundsParams")
	params.Font = t.FontFace
	params.Size = t.TextSize
	params.Width = 100000
	local debuts = {}
	local debut = ""
	for _, g in lettres do
		debut ..= g
		params.Text = debut
		local ok, taille = pcall(function()
			return TextService:GetTextBoundsAsync(params)
		end)
		local _arg0 = if ok then taille.X else 0
		table.insert(debuts, _arg0)
	end
	-- Calé sur la largeur que Roblox dessine vraiment (TextBounds), un peu différente de la mesure de TextService.
	local mesuree = debuts[#debuts]
	local k = if largeurReelle > 0 and mesuree > 0 then largeurReelle / mesuree else 1
	for i = 0, #debuts - 1 do
		debuts[i + 1] *= k
	end
	local largeur = debuts[#debuts]
	local hauteur = t.TextSize * t.LineHeight
	local ax = if t.TextXAlignment == Enum.TextXAlignment.Left then 0 elseif t.TextXAlignment == Enum.TextXAlignment.Right then 1 else 0.5
	local ay = if t.TextYAlignment == Enum.TextYAlignment.Top then 0 elseif t.TextYAlignment == Enum.TextYAlignment.Bottom then 1 else 0.5
	local sortie = {}
	-- ▼ ReadonlyArray.forEach ▼
	local _callback_1 = function(g, i)
		local avant = if i > 0 then debuts[i] else 0
		local l = Instance.new("TextLabel")
		l.Name = `LupoLettre{i + 1}`
		l.Text = g
		l.FontFace = t.FontFace
		l.TextSize = t.TextSize
		l.LineHeight = t.LineHeight
		l.TextColor3 = t.TextColor3
		l.TextTransparency = transparence
		l.TextStrokeColor3 = t.TextStrokeColor3
		l.TextStrokeTransparency = t.TextStrokeTransparency
		l.ZIndex = t.ZIndex
		l.BackgroundTransparency = 1
		l.Position = UDim2.new(ax, avant - ax * largeur, ay, -ay * hauteur)
		l.Size = UDim2.fromOffset(debuts[i + 1] - avant, hauteur)
		for _, e in recopies do
			e:Clone().Parent = l
		end
		l:SetAttribute("LupoLettre", i + 1)
		l.Parent = t
		table.insert(sortie, l)
	end
	for _k, _v in lettres do
		_callback_1(_v, _k - 1, lettres)
	end
	-- ▲ ReadonlyArray.forEach ▲
	for _, l in sortie do
		for _1, e in l:GetChildren() do
			if contourDuTexte(e) then
				e.Enabled = true
			end
		end
	end
	return sortie
end
--* Objet qui porte la propriété : « UIScale.Scale » → l'UIScale de la cible (créé s'il manque), sinon la cible. 
local function porteurPropriete(cible, prop)
	local morceaux = string.split(prop, ".")
	if #morceaux < 2 then
		return { cible, prop }
	end
	local classe = morceaux[1]
	local sous = cible:FindFirstChildWhichIsA(classe)
	if not sous and classe == "UIScale" then
		sous = Instance.new("UIScale")
		sous.Parent = cible
	end
	return { sous, morceaux[2] }
end
local lire = function(o, champ)
	local ok, v = pcall(function()
		return o[champ]
	end)
	return if ok then v else nil
end
--* Valeur Roblox à partir des nombres du moteur, du même type que la valeur d'origine (`base`). 
local function convertir(base, v, courant)
	local n = v.nombres
	if not n then
		return v.brut
	end
	local ref = if v.ajout then courant else nil
	local _base = base
	local t = typeof(_base)
	if t == "number" then
		return (if ref ~= nil then ref else 0) + n[1]
	end
	if t == "UDim2" and #n >= 4 then
		local r = ref
		return if r then UDim2.new(r.X.Scale + n[1], r.X.Offset + n[2], r.Y.Scale + n[3], r.Y.Offset + n[4]) else UDim2.new(n[1], n[2], n[3], n[4])
	end
	if t == "UDim" and #n >= 2 then
		local r = ref
		return if r then UDim.new(r.Scale + n[1], r.Offset + n[2]) else UDim.new(n[1], n[2])
	end
	if t == "Vector2" and #n >= 2 then
		local r = ref
		return if r then Vector2.new(r.X + n[1], r.Y + n[2]) else Vector2.new(n[1], n[2])
	end
	if t == "Color3" and #n >= 3 then
		local k = if n[1] > 1 or n[2] > 1 or n[3] > 1 then 255 else 1
		local r = ref
		local c = function(i, x)
			return math.clamp((if r then x else 0) + n[i + 1] / k, 0, 1)
		end
		return if r then Color3.new(c(0, r.R), c(1, r.G), c(2, r.B)) else Color3.new(c(0, 0), c(1, 0), c(2, 0))
	end
	return nil
end
--[[
	*
	 * Branche toutes les animations LupoClips d'un écran (déjà dans PlayerGui). Côté CLIENT seulement.
	 * Renvoie une fonction qui arrête tout. Les erreurs de format sont affichées une fois dans la sortie (warn).
	 
]]
local function brancherAnimations(ecran)
	local branches = {}
	local bases = {}
	local connexions = {}
	local baseDe = function(o, champ)
		local _o = o
		local m = bases[_o]
		if not m then
			m = {}
			local _o_1 = o
			local _m = m
			bases[_o_1] = _m
		end
		local _m = m
		local _champ = champ
		if not (_m[_champ] ~= nil) then
			local _m_1 = m
			local _champ_1 = champ
			local _arg1 = lire(o, champ)
			_m_1[_champ_1] = _arg1
		end
		local _m_1 = m
		local _champ_1 = champ
		return _m_1[_champ_1]
	end
	--* Recalcule toutes les valeurs (clips démarrés), additionne les « ajout », pose chaque propriété une fois. 
	local appliquer = function()
		local valeurs = {}
		for _, b in branches do
			if not b.demarre then
				continue
			end
			local _exp = b.clip.pistes
			-- ▼ ReadonlyArray.forEach ▼
			local _callback = function(p, i)
				local _exp_1 = b.cibles[i + 1]
				-- ▼ ReadonlyArray.forEach ▼
				local _callback_1 = function(cible, index)
					local v = MOTEUR.valeurPiste(b.clip, p, b.lecture.t, index)
					local _binding = porteurPropriete(cible, v.prop)
					local objet = _binding[1]
					local champ = _binding[2]
					if not objet then
						return nil
					end
					local base = baseDe(objet, champ)
					local m = valeurs[objet]
					if not m then
						m = {}
						local _m = m
						valeurs[objet] = _m
					end
					local courant = if m[champ] ~= nil then m[champ] else base
					local x = convertir(base, v, courant)
					if x ~= nil then
						m[champ] = x
					end
				end
				for _k, _v in _exp_1 do
					_callback_1(_v, _k - 1, _exp_1)
				end
				-- ▲ ReadonlyArray.forEach ▲
			end
			for _k, _v in _exp do
				_callback(_v, _k - 1, _exp)
			end
			-- ▲ ReadonlyArray.forEach ▲
		end
		for objet, m in valeurs do
			for champ, x in m do
				pcall(function()
					objet[champ] = x
					return objet[champ]
				end)
			end
		end
	end
	local evenement = function(porteur, ev)
		local change = false
		for _, b in branches do
			if #b.cibles == 0 or b.porteur ~= porteur then
				continue
			end
			local avant = b.lecture.actif
			MOTEUR.evenement(b.clip, b.lecture, ev)
			if b.lecture.actif and not avant then
				b.demarre = true
			end
			if b.lecture.actif then
				change = true
			end
		end
		if change then
			appliquer()
		end
	end
	local brancher = function(porteur)
		local texte = porteur:GetAttribute("LupoClips")
		if not (type(texte) == "string") then
			return nil
		end
		local ok, json = pcall(function()
			return HttpService:JSONDecode(texte)
		end)
		if not ok then
			warn(`AnimLupo : LupoClips de {porteur:GetFullName()} n'est pas un JSON valide.`)
			return nil
		end
		local lu = MOTEUR.compiler(json, porteur:GetFullName())
		for _, e in lu.erreurs do
			warn(`AnimLupo : {e}`)
		end
		for _, clip in lu.clips do
			local _exp = clip.pistes
			-- ▼ ReadonlyArray.map ▼
			local _newValue = table.create(#_exp)
			local _callback = function(p)
				local c = trouverCibles(porteur, p.cible)
				if not p.parLettre then
					return c
				end
				local lettres = {}
				for _1, t in c do
					for _2, l in decouperLettres(t, `{porteur:GetFullName()} ({p.prop})`) do
						table.insert(lettres, l)
					end
				end
				return lettres
			end
			for _k, _v in _exp do
				_newValue[_k] = _callback(_v, _k - 1, _exp)
			end
			-- ▲ ReadonlyArray.map ▲
			local cibles = _newValue
			local nb = 0
			for _1, c in cibles do
				if #c > nb then
					nb = #c
				end
			end
			local _arg0 = {
				clip = clip,
				lecture = MOTEUR.nouvelleLecture(),
				demarre = false,
				cibles = cibles,
				nbCibles = nb,
				porteur = porteur,
			}
			table.insert(branches, _arg0)
		end
		if porteur:IsA("GuiObject") then
			local _arg0 = porteur.MouseEnter:Connect(function()
				return evenement(porteur, "entre")
			end)
			table.insert(connexions, _arg0)
			local _arg0_1 = porteur.MouseLeave:Connect(function()
				return evenement(porteur, "sort")
			end)
			table.insert(connexions, _arg0_1)
			local _arg0_2 = porteur:GetPropertyChangedSignal("Visible"):Connect(function()
				if porteur.Visible then
					evenement(porteur, "montre")
				end
			end)
			table.insert(connexions, _arg0_2)
		end
		if porteur:IsA("LayerCollector") then
			local _arg0 = porteur:GetPropertyChangedSignal("Enabled"):Connect(function()
				if porteur.Enabled then
					evenement(porteur, "montre")
				end
			end)
			table.insert(connexions, _arg0)
		end
		if porteur:IsA("GuiButton") then
			local _arg0 = porteur.Activated:Connect(function()
				return evenement(porteur, "clic")
			end)
			table.insert(connexions, _arg0)
		end
		evenement(porteur, "montre")
	end
	if ecran:GetAttribute("LupoClips") ~= nil then
		brancher(ecran)
	end
	for _, o in ecran:GetDescendants() do
		if o:GetAttribute("LupoClips") ~= nil then
			brancher(o)
		end
	end
	local _arg0 = RunService.RenderStepped:Connect(function(dt)
		local bouge = false
		for _, b in branches do
			if MOTEUR.avancer(b.clip, b.lecture, dt, b.nbCibles) then
				bouge = true
			end
		end
		if bouge then
			appliquer()
		end
	end)
	table.insert(connexions, _arg0)
	return function()
		for _, c in connexions do
			c:Disconnect()
		end
	end
end
return {
	creerMoteur = creerMoteur,
	brancherAnimations = brancherAnimations,
	STYLES_EASE = STYLES_EASE,
	DIRECTIONS_EASE = DIRECTIONS_EASE,
	QUAND = QUAND,
	FORMATS = FORMATS,
}
