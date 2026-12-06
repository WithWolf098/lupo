// Calculateur de chances d'un œuf / coffre / tirage (table pondérée de src/shared/equilibrage.ts).
//   node "<dossier de ce skill>/chances.mjs" src/shared/equilibrage.ts OEUF_BASE [--prix 100] [--gain-minute 50]
//        [--chance 2 --sur dragon,licorne] [--json]
// La table = un tableau exporté d'objets { id, poids } (poids relatifs, total libre).
// --prix : prix d'un tirage (monnaie du jeu ou Robux) → coût moyen pour obtenir chaque objet.
// --gain-minute : monnaie gagnée par minute de jeu → temps moyen (joueur simulé ; un vrai joueur est 3 à 5× plus lent).
// --chance k --sur a,b : effet d'un bonus « chance ×k » appliqué aux objets a et b (les autres gardent leur poids).
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (nom) => {
	const i = args.indexOf(`--${nom}`);
	return i >= 0 ? args[i + 1] : undefined;
};
const positions = [];
for (let i = 0; i < args.length; i++) {
	if (args[i] === "--json") continue;
	if (args[i].startsWith("--")) i++; // option suivie de sa valeur
	else positions.push(args[i]);
}
const [fichier, nomTable] = positions;
if (!fichier || !nomTable) {
	console.error("Usage : node chances.mjs <fichier.ts> <NOM_DE_LA_TABLE> [--prix N] [--gain-minute N] [--chance k --sur id1,id2] [--json]");
	process.exit(1);
}

const mod = await import(pathToFileURL(resolve(fichier)).href);
const table = mod[nomTable];
if (!Array.isArray(table) || !table.every((e) => e && typeof e.poids === "number" && e.poids >= 0)) {
	console.error(`« ${nomTable} » n'est pas un tableau d'objets { id, poids } dans ${fichier}`);
	process.exit(1);
}

const prix = Number(opt("prix")) || 0;
const gainMinute = Number(opt("gain-minute")) || 0;
const k = Number(opt("chance")) || 1;
const sur = new Set((opt("sur") || "").split(",").filter(Boolean));

/** Tirages pour avoir au moins une fois l'objet avec une probabilité q. */
const tiragesPour = (p, q) => (p <= 0 ? Infinity : p >= 1 ? 1 : Math.ceil(Math.log(1 - q) / Math.log(1 - p)));

/** % affichés aux joueurs : assez de décimales pour qu'aucun objet possible ne montre 0 %. */
function affiche(pct) {
	if (pct === 0) return "0 %";
	let d = 2;
	while (Number(pct.toFixed(d)) === 0 && d < 6) d++;
	return `${pct.toFixed(d).replace(".", ",")} %`;
}

function calculer(poidsDe) {
	const total = table.reduce((s, e) => s + poidsDe(e), 0);
	return table.map((e) => {
		const p = total > 0 ? poidsDe(e) / total : 0;
		const ligne = {
			id: e.id ?? e.nom ?? "?",
			poids: poidsDe(e),
			"% affiché": affiche(p * 100),
			"1 sur": p > 0 ? Math.round(1 / p).toLocaleString("fr-FR") : "jamais",
			"tirages 50 %": tiragesPour(p, 0.5),
			"tirages 90 %": tiragesPour(p, 0.9),
			"tirages 99 %": tiragesPour(p, 0.99),
		};
		if (prix) ligne["coût moyen"] = p > 0 ? Math.round(prix / p).toLocaleString("fr-FR") : "—";
		if (gainMinute && prix) ligne["temps moyen"] = p > 0 ? duree(prix / p / gainMinute) : "—";
		return ligne;
	});
}

function duree(minutes) {
	const fr = (n, d) => n.toFixed(d).replace(".", ",");
	if (minutes < 60) return `${fr(minutes, minutes < 10 ? 1 : 0)} min`;
	if (minutes < 60 * 24) return `${fr(minutes / 60, 1)} h`;
	return `${fr(minutes / 60 / 24, 1)} j`;
}

const base = calculer((e) => e.poids);
const resultat = { table: nomTable, total: table.reduce((s, e) => s + e.poids, 0), base };
if (k !== 1 && sur.size) {
	const inconnus = [...sur].filter((id) => !table.some((e) => e.id === id));
	resultat.avecChance = calculer((e) => (sur.has(e.id) ? e.poids * k : e.poids));
	resultat.chance = { multiplicateur: k, sur: [...sur], inconnus };
}

if (args.includes("--json")) {
	console.log(JSON.stringify(resultat, null, 2));
} else {
	console.log(`Table ${nomTable} (total des poids ${resultat.total})`);
	console.table(base);
	if (resultat.avecChance) {
		console.log(`Avec chance ×${k} sur ${[...sur].join(", ")} (à afficher aux joueurs tel quel si le bonus s'achète) :`);
		if (resultat.chance.inconnus.length) console.log(`  ⚠ ids absents de la table : ${resultat.chance.inconnus.join(", ")}`);
		console.table(resultat.avecChance);
	}
	console.log("Rappel : « 1 sur 100 » ne garantit rien en 100 tirages (63 % de chances seulement). Le temps est celui d'un joueur simulé ; vrai joueur ×3 à ×5.");
}
