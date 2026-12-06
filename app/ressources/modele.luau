-- Lancé par Lupo avec Lune (outils/lune.exe) : convertit un modèle .rbxmx (XML) en .rbxm binaire,
-- le seul format que le plugin Studio sait lire (SerializationService).
--
--   lune run modele.luau <entree.rbxmx> <sortie.rbxm>
-- Imprime « OK » ou « ERREUR message ».

local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")

local ok, err = pcall(function()
	local instances = roblox.deserializeModel(fs.readFile(process.args[1]))
	fs.writeFile(process.args[2], roblox.serializeModel(instances, false))
end)
if ok then
	print("OK")
else
	print("ERREUR " .. tostring(err))
	process.exit(1)
end
