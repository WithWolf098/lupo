-- Évalue cas.json avec le moteur compilé en Luau (comme le jeu) ; comparé au JavaScript par generer.mjs.
local fs = require("@lune/fs")
local serde = require("@lune/serde")
local process = require("@lune/process")
local Moteur = require("./out/shared/MoteurAnim")

local function estTableau(v)
	if type(v) ~= "table" then return false end
	if v[1] ~= nil then return true end
	return next(v) == nil
end
local L = {
	sin = math.sin, cos = math.cos, sqrt = math.sqrt, exp = math.exp, pow = function(a, b) return a ^ b end,
	floor = math.floor, abs = math.abs, pi = math.pi,
	estNombre = function(v) return type(v) == "number" end,
	estTexte = function(v) return type(v) == "string" end,
	estBooleen = function(v) return type(v) == "boolean" end,
	estTableau = estTableau,
	estObjet = function(v) return type(v) == "table" and not estTableau(v) end,
	taille = function(t) return #t end,
	enTexte = function(n) return tostring(n) end,
}
local M = Moteur.creerMoteur(L)
local cas = serde.decode("json", fs.readFile(process.args[1]))
local sortie = {}
local function ajouter(e) table.insert(sortie, e) end
for _, s in Moteur.STYLES_EASE do
	for _, d in Moteur.DIRECTIONS_EASE do
		for i, x in cas.x do
			ajouter({ cle = `courbe:{s}.{d}:{i - 1}`, n = { M.courbe(M.lireEase(`{s}.{d}`, {}, ""), x, x) } })
		end
	end
end
for k, r in cas.ressorts do
	for i, t in cas.temps do
		ajouter({ cle = `ressort:{k - 1}:{i - 1}`, n = { M.courbe(M.lireEase({ "Ressort", r[1], r[2] }, {}, ""), 0, t) } })
	end
end
for i, v in cas.compteurs do
	for _, f in { "entier", "milliers", "court" } do
		ajouter({ cle = `compteur:{i - 1}:{f}`, texte = M.formaterCompteur(v, f) })
	end
end
for c, liste in cas.clips do
	local r = M.compiler(liste, "Test")
	ajouter({ cle = `erreurs:{c - 1}`, erreurs = #r.erreurs })
	for k, clip in r.clips do
		for pi, p in clip.pistes do
			for idx = 0, 2 do
				for ti, t in cas.temps do
					local v = M.valeurPiste(clip, p, t, idx)
					local e = { cle = `c{c - 1}:k{k - 1}:p{pi - 1}:i{idx}:t{ti - 1}:{v.prop}` }
					if v.nombres then
						e.n = v.nombres
					elseif type(v.brut) == "string" or type(v.brut) == "boolean" then
						e.texte = tostring(v.brut)
					end
					ajouter(e)
				end
			end
		end
	end
	for k, clip in r.clips do
		for _, nb in { 1, 3 } do
			ajouter({ cle = `duree:{c - 1}:{k - 1}:{nb}`, n = { M.dureeTotale(clip, nb) } })
		end
	end
end
print(serde.encode("json", sortie))
