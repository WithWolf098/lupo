/** Traductions anglaises (recettes et comparaison des variantes). Clé = texte français EXACT passé à t(). */
export const EN_RECETTES: Record<string, string> = {
  // ---- Recettes.tsx ----
  sujet: 'subject',
  'Aucune recette pour l’instant': 'No recipes yet',
  'Sur un asset validé qui te plaît, clique « Garder la recette » : sa consigne devient un modèle que tu réutilises dans tous tes jeux.':
    'On an approved asset you like, click “Keep the recipe”: its prompt becomes a template you can reuse in all your games.',
  'Seul le sujet change': 'Only the subject changes',
  'une épée, un bouclier…': 'a sword, a shield…',
  'la direction artistique du jeu est ajoutée à chaque fois.': 'the game’s art direction is added every time.',
  '{sujet} = ce qui change à chaque fois.': '{sujet} = what changes each time.',
  'utilisée {n} fois': 'used {n} times',
  'venue de {projet}': 'from {projet}',
  'Ouvre « Créer » avec cette recette : tu n’écris que le sujet': 'Opens “Create” with this recipe: you only write the subject',
  Utiliser: 'Use',
  'Renommer ou changer la consigne': 'Rename or change the prompt',
  'Ouvre l’asset d’où vient la recette': 'Opens the asset this recipe comes from',
  'Voir l’exemple': 'See the example',
  'Supprime la recette (les assets faits avec restent)': 'Deletes the recipe (assets made with it stay)',
  'Garder la recette': 'Keep the recipe',
  'La consigne de cet asset devient un modèle pour tous tes jeux.': 'This asset’s prompt becomes a template for all your games.',
  'Type : {type}.': 'Type: {type}.',
  'Lupo prépare la recette…': 'Lupo is preparing the recipe…',
  '{sujet} = ce qui change à chaque fois (l’objet, le personnage…). La direction artistique du jeu est ajoutée au moment de l’utilisation.':
    '{sujet} = what changes each time (the object, the character…). The game’s art direction is added when the recipe is used.',
  'Sans {sujet}, le sujet sera écrit devant la consigne.': 'Without {sujet}, the subject is written before the prompt.',
  // ---- CreerAsset.tsx ----
  Recette: 'Recipe',
  'Aucune : j’écris ma consigne': 'None: I write my own prompt',
  Sujet: 'Subject',
  'Ex. : une épée en feu': 'E.g. a flaming sword',
  'Consigne de la recette « {nom} »': 'Prompt of the “{nom}” recipe',
  'Reprend la consigne de la recette dans la description, pour la changer': 'Copies the recipe’s prompt into the description so you can change it',
  'Modifier la consigne': 'Edit the prompt',
  'Lupo écrit d’autres versions de ta consigne et les lance ensemble : tu choisis la meilleure':
    'Lupo writes other versions of your prompt and runs them together: you pick the best one',
  Comparer: 'Compare',
  '{n} au plus avec {service} (lent ou lourd)': '{n} at most with {service} (slow or heavy)',
  'Une seule version': 'A single version',
  '{n} versions côte à côte': '{n} versions side by side',
  Non: 'No',
  'Lupo écrit {n} versions de ta consigne et les lance côte à côte (coût × {n}) : tu choisis la meilleure dans l’asset.':
    'Lupo writes {n} versions of your prompt and runs them side by side (cost × {n}): you pick the best one in the asset.',
  // ---- Assets.tsx ----
  'Recette « {nom} » gardée : Assets → Recettes': 'Recipe “{nom}” kept: Assets → Recipes',
  'Tes consignes gardées, réutilisables dans tous tes jeux': 'Your kept prompts, reusable in all your games',
  Recettes: 'Recipes',
  'Les versions lancées ensemble, côte à côte': 'The versions run together, side by side',
  'Comparer les {n} versions': 'Compare the {n} versions',
  'Version {l}': 'Version {l}',
  'Voir une seule version': 'View a single version',
  choisie: 'chosen',
  'Voir en grand': 'View large',
  'Choix de la version…': 'Choosing the version…',
  'Cette version devient celle de l’asset (les agents la reprendront)': 'This version becomes the asset’s version (agents will use it)',
  Choisie: 'Chosen',
  Choisir: 'Choose',
  'Garde la consigne de la révision {n} comme modèle pour tous tes jeux (seul le sujet changera)':
    'Keeps the prompt of revision {n} as a template for all your games (only the subject will change)',
  // ---- Skills perso (SkillsPerso.tsx, carte de recette, Réglages) ----
  'Skill perso': 'Personal skill',
  'En faire un skill': 'Make it a skill',
  Skill: 'Skill',
  'Une fiche que tes agents lisent quand la demande correspond : ils refont ce genre d’asset comme tu l’aimes, dans tous tes jeux.':
    'A guide your agents read when a request matches: they remake this kind of asset the way you like it, in all your games.',
  'Gardé sur ce PC (dossier de Lupo), jamais dans tes projets.': 'Kept on this PC (Lupo’s folder), never in your projects.',
  'Reste sur ce PC.': 'Stays on this PC.',
  'Sonnet écrit le skill… (30 s à 1 min)': 'Sonnet is writing the skill… (30 s to 1 min)',
  Contenu: 'Content',
  'Garde l’en-tête entre les lignes « --- » : sa « description » dit aux agents quand lire le skill.':
    'Keep the header between the “---” lines: its “description” tells agents when to read the skill.',
  'Sonnet réécrit le skill depuis la recette et ses exemples': 'Sonnet rewrites the skill from the recipe and its examples',
  Réécrire: 'Rewrite',
  'Garder le skill': 'Keep the skill',
  'Relire ou réécrire le skill « {nom} »': 'Review or rewrite the skill “{nom}”',
  'Sonnet en écrit un skill : tes agents refont ce genre d’asset comme tu l’aimes':
    'Sonnet writes a skill from it: your agents remake this kind of asset the way you like it',
  'Écrit pour toi depuis une recette (Assets → Recettes). Reste sur ce PC.': 'Written for you from a recipe (Assets → Recipes). Stays on this PC.',
  perso: 'personal',
  'Relire ou modifier le skill': 'Review or edit the skill',
  'Supprime le skill (la recette reste)': 'Deletes the skill (the recipe stays)',
  'Les skills « perso » viennent de tes recettes (Assets → Recettes → En faire un skill).':
    '“Personal” skills come from your recipes (Assets → Recipes → Make it a skill).',
};
