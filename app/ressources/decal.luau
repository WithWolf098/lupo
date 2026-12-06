-- Lit un Decal (.rbxm binaire ou .rbxmx) et imprime l'id de son image : « IMAGE <id> » (ou « ERREUR … »).
-- Lancé par Lupo : lune run decal.luau <fichier>
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")

local ok, res = pcall(function()
	local instances = roblox.deserializeModel(fs.readFile(process.args[1]))
	local function chercher(i)
		if i.ClassName == "Decal" or i.ClassName == "Texture" then
			for _, nom in { "Texture", "TextureContent" } do
				local okP, v = pcall(function()
					return i[nom]
				end)
				local id = okP and v ~= nil and string.match(tostring(v), "(%d%d%d%d%d+)")
				if id then
					return id
				end
			end
		end
		for _, e in i:GetChildren() do
			local id = chercher(e)
			if id then
				return id
			end
		end
		return nil
	end
	for _, i in instances do
		local id = chercher(i)
		if id then
			return id
		end
	end
	return nil
end)

if ok and res then
	print("IMAGE " .. res)
else
	print("ERREUR " .. (if ok then "pas de Decal" else tostring(res)))
end
