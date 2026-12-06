-- Lancé par Lupo avec Lune (outils/lune.exe) : fabrique une vraie animation Roblox (KeyframeSequence, .rbxm binaire)
-- à partir d'une animation Lupo déjà convertie en arbre de poses par l'interface (animationRoblox.ts → versRoblox).
--
--   lune run animation.luau <entree.json> <sortie.rbxm>
-- Imprime « OK » ou « ERREUR message ».
--
-- Format de l'entrée :
--   { nom, boucle, priorite, keyframes: [ { t, marqueur?, poses: Pose } ] }
--   Pose = { n = nom de la pièce, cf = {12 nombres} ou nil (pose de structure), e = style, s = sens, f = { Pose… } }

local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")

local Instance = roblox.Instance
local CFrame = roblox.CFrame
local Enum = roblox.Enum

local function pose(parent, d)
	local p = Instance.new("Pose")
	p.Name = d.n
	if d.cf then
		local c = d.cf
		p.CFrame = CFrame.new(c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11], c[12])
		p.Weight = 1
		p.EasingStyle = Enum.PoseEasingStyle[d.e or "Linear"]
		p.EasingDirection = Enum.PoseEasingDirection[d.s or "In"]
	else
		-- Pièce non animée dans ce keyframe : sert seulement à porter ses enfants.
		p.Weight = 0
	end
	p.Parent = parent
	for _, f in d.f or {} do
		pose(p, f)
	end
end

local ok, err = pcall(function()
	local a = serde.decode("json", fs.readFile(process.args[1]))
	local ks = Instance.new("KeyframeSequence")
	ks.Name = a.nom or "Animation"
	ks.Loop = a.boucle == true
	ks.Priority = Enum.AnimationPriority[a.priorite or "Action"]
	for _, k in a.keyframes do
		local kf = Instance.new("Keyframe")
		kf.Time = k.t
		kf.Name = "Keyframe"
		pose(kf, k.poses)
		if k.marqueur then
			local m = Instance.new("KeyframeMarker")
			m.Name = k.marqueur
			m.Parent = kf
		end
		kf.Parent = ks
	end
	fs.writeFile(process.args[2], roblox.serializeModel({ ks }, false))
end)
if ok then
	print("OK")
else
	print("ERREUR " .. tostring(err))
	process.exit(1)
end
