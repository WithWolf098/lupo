// Roblox Studio : insérer un modèle envoyé sur Roblox dans la place ouverte.
// Passe par le plugin Lupo (commande `code`), plus par le MCP officiel de Roblox (StudioMCP.exe).
import type { StudioRoblox } from '../shared/api';
import { envoyerAuStudio, etatStudio, studioConnecte } from './pluginStudio';

/** Les Studio connectés à Lupo (plugin Lupo). */
export async function listerStudios(): Promise<StudioRoblox[]> {
  return etatStudio().studios.map((s) => ({ id: s.session, nom: s.aJour ? s.nom : `${s.nom} (plugin ancien : redémarre Studio)` }));
}

/** Chaîne Luau sûre (octets hors ASCII simple écrits en \ddd). */
function chaineLuau(t: string): string {
  return `"${[...Buffer.from(t, 'utf8')].map((o) => (/[A-Za-z0-9 _.-]/.test(String.fromCharCode(o)) ? String.fromCharCode(o) : `\\${o}`)).join('')}"`;
}

/** Code Luau exécuté par le plugin : charge l'asset, le pose devant la caméra et le sélectionne. */
function codeInsertion(assetId: string, nom: string): string {
  return `local id = ${Number(assetId)}
local nom = ${chaineLuau(nom)}
local objets = {}
local ok, conteneur = pcall(function() return game:GetService("InsertService"):LoadAsset(id) end)
if ok and typeof(conteneur) == "Instance" then
	objets = conteneur:GetChildren()
else
	local ok2, liste = pcall(function() return game:GetObjects("rbxassetid://" .. id) end)
	if not ok2 or type(liste) ~= "table" then
		error("Roblox refuse de charger l'asset " .. id .. " : " .. tostring(conteneur))
	end
	objets = liste
	conteneur = nil
end
if #objets == 0 then
	error("L'asset " .. id .. " est vide (Roblox ne l'a peut-être pas encore fini de traiter).")
end
local racine = objets[1]
if #objets > 1 then
	racine = Instance.new("Model")
	for _, o in objets do o.Parent = racine end
end
racine.Name = nom
racine.Parent = workspace
local camera = workspace.CurrentCamera
if camera and racine:IsA("PVInstance") then
	local cf = camera.CFrame
	racine:PivotTo(CFrame.new(cf.Position + cf.LookVector * 20))
end
if conteneur then conteneur:Destroy() end
game:GetService("Selection"):Set({ racine })
return racine:GetFullName()`;
}

/** Insère un asset Roblox (modèle) dans la place ouverte de ce Studio. Renvoie un message. */
export async function insererDansStudio(session: string, assetId: string, nom: string): Promise<string> {
  const s = studioConnecte(session);
  if (!s) throw new Error('Ce Studio n’est plus connecté à Lupo.');
  if (!s.aJour) throw new Error('Le plugin Lupo de ce Studio est ancien : redémarre Studio.');
  const r = await envoyerAuStudio(session, 'code', { code: codeInsertion(assetId, nom), delai: 60 }, 90_000);
  if (!r.ok) {
    const e = Array.isArray(r.erreurs) ? (r.erreurs as unknown[]).map(String).join('\n') : String(r.erreur ?? 'Studio a refusé l’insertion.');
    throw new Error(e.replace(/^.*?:\d+: /, ''));
  }
  return `Inséré : ${(((r.retour as string[]) ?? [])[0] ?? nom).replace(/^"|"$/g, '')}`;
}
