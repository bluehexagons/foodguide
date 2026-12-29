import type { AnalysisRow } from './models.js';

export type FilterState = 'normal' | 'required' | 'excluded';
interface InitialFilters {
	excludedIngredients?: Iterable<string>;
	excludedRecipes?: Iterable<string>;
}

/** Analyzer filter state is independent of the icons that display it. */
export function createAnalysisFilters({
	excludedIngredients = [],
	excludedRecipes = [],
}: InitialFilters = {}) {
	const requiredIngredients = new Set<string>();
	const initialIngredients = new Set(excludedIngredients);
	const initialRecipes = new Set(excludedRecipes);
	const blockedIngredients = new Set(initialIngredients);
	const blockedRecipes = new Set(initialRecipes);
	let requiredRecipe: string | null = null;

	const ingredientState = (id: string): FilterState =>
		requiredIngredients.has(id)
			? 'required'
			: blockedIngredients.has(id)
				? 'excluded'
				: 'normal';
	const recipeState = (id: string): FilterState =>
		requiredRecipe === id ? 'required' : blockedRecipes.has(id) ? 'excluded' : 'normal';

	return {
		ingredientState,
		recipeState,
		reset() {
			requiredIngredients.clear();
			requiredRecipe = null;
			blockedIngredients.clear();
			blockedRecipes.clear();
			for (const id of initialIngredients) {
				blockedIngredients.add(id);
			}
			for (const id of initialRecipes) {
				blockedRecipes.add(id);
			}
		},
		cycleIngredient(id: string, reverse = false) {
			const cycle: FilterState[] = reverse
				? ['normal', 'excluded', 'required']
				: ['normal', 'required', 'excluded'];
			const next = cycle[(cycle.indexOf(ingredientState(id)) + 1) % cycle.length];
			requiredIngredients.delete(id);
			blockedIngredients.delete(id);
			if (next === 'required') {
				requiredIngredients.add(id);
			}
			if (next === 'excluded') {
				blockedIngredients.add(id);
			}
		},
		cycleRecipe(id: string) {
			if (blockedRecipes.has(id)) {
				blockedRecipes.delete(id);
				requiredRecipe = null;
			} else if (requiredRecipe === id) {
				requiredRecipe = null;
				blockedRecipes.add(id);
			} else {
				blockedRecipes.clear();
				requiredRecipe = id;
			}
		},
		toggleRecipeExclusion(id: string) {
			requiredRecipe = null;
			blockedRecipes.has(id) ? blockedRecipes.delete(id) : blockedRecipes.add(id);
		},
		matches({ recipe, ingredients }: Pick<AnalysisRow, 'recipe' | 'ingredients'>) {
			if (
				(requiredRecipe && recipe.id !== requiredRecipe) ||
				(blockedRecipes.size > 0 && blockedRecipes.has(recipe.id))
			) {
				return false;
			}
			if (blockedIngredients.size > 0) {
				for (let i = 0; i < ingredients.length; i++) {
					if (blockedIngredients.has(ingredients[i].key)) {
						return false;
					}
				}
			}
			// This runs for every retained row; avoid copying a set for each match.
			if (requiredIngredients.size > 0) {
				for (const id of requiredIngredients) {
					let found = false;
					for (let i = 0; i < ingredients.length; i++) {
						if (ingredients[i].key === id) {
							found = true;
							break;
						}
					}
					if (!found) {
						return false;
					}
				}
			}
			return true;
		},
	};
}
