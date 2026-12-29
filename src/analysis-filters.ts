import type { AnalysisRow } from './models.js';

export type FilterState = 'normal' | 'required' | 'excluded';
/** Internal symbols storing 30-bit Smi bitmasks on analyzer rows for O(1) filter matching. */
export const FILTER_M0 = Symbol('filterM0');
export const FILTER_M1 = Symbol('filterM1');
export const FILTER_M2 = Symbol('filterM2');
export const FILTER_M3 = Symbol('filterM3');
export const FILTER_RECIPE = Symbol('filterRecipe');

export type FilterTaggedRow = Pick<AnalysisRow, 'recipe' | 'ingredients'> & {
	[FILTER_M0]?: number;
	[FILTER_M1]?: number;
	[FILTER_M2]?: number;
	[FILTER_M3]?: number;
	[FILTER_RECIPE]?: number;
};

interface InitialFilters {
	excludedIngredients?: Iterable<string>;
	excludedRecipes?: Iterable<string>;
	/** Optional ingredient key list (<= 120 items) matching row bitmask indices. */
	ingredientKeys?: readonly string[];
	/** Optional recipe id list matching row recipe indices. */
	recipeIds?: readonly string[];
}

/** Analyzer filter state is independent of the icons that display it. */
export function createAnalysisFilters({
	excludedIngredients = [],
	excludedRecipes = [],
	ingredientKeys,
	recipeIds,
}: InitialFilters = {}) {
	const requiredIngredients = new Set<string>();
	const initialIngredients = new Set(excludedIngredients);
	const initialRecipes = new Set(excludedRecipes);
	const blockedIngredients = new Set(initialIngredients);
	const blockedRecipes = new Set(initialRecipes);
	let requiredRecipe: string | null = null;

	const useBitmasks =
		ingredientKeys !== undefined && ingredientKeys.length <= 120 && recipeIds !== undefined;
	const ingredientBit = new Map<string, number>();
	if (useBitmasks && ingredientKeys) {
		for (let i = 0; i < ingredientKeys.length; i++) {
			ingredientBit.set(ingredientKeys[i], i);
		}
	}
	const recipeIndicesById = new Map<string, number[]>();
	if (useBitmasks && recipeIds) {
		for (let i = 0; i < recipeIds.length; i++) {
			const id = recipeIds[i];
			let list = recipeIndicesById.get(id);
			if (!list) {
				list = [];
				recipeIndicesById.set(id, list);
			}
			list.push(i);
		}
	}

	let blockedM0 = 0;
	let blockedM1 = 0;
	let blockedM2 = 0;
	let blockedM3 = 0;
	let requiredM0 = 0;
	let requiredM1 = 0;
	let requiredM2 = 0;
	let requiredM3 = 0;
	let hasBlockedIngredients = false;
	let hasRequiredIngredients = false;
	let missingRequiredIngredient = false;
	const blockedRecipeFlags = new Uint8Array(useBitmasks && recipeIds ? recipeIds.length : 0);
	const requiredRecipeFlags = new Uint8Array(useBitmasks && recipeIds ? recipeIds.length : 0);
	let hasBlockedRecipes = false;
	let requiredRecipeIdx = -1;
	let requiredIngredientKeys: string[] = [];

	const syncCaches = () => {
		requiredIngredientKeys = Array.from(requiredIngredients);
		if (!useBitmasks) {
			return;
		}
		blockedM0 = 0;
		blockedM1 = 0;
		blockedM2 = 0;
		blockedM3 = 0;
		for (const id of blockedIngredients) {
			const idx = ingredientBit.get(id);
			if (idx === undefined) {
				continue;
			}
			if (idx < 30) {
				blockedM0 |= 1 << idx;
			} else if (idx < 60) {
				blockedM1 |= 1 << (idx - 30);
			} else if (idx < 90) {
				blockedM2 |= 1 << (idx - 60);
			} else {
				blockedM3 |= 1 << (idx - 90);
			}
		}
		hasBlockedIngredients = (blockedM0 | blockedM1 | blockedM2 | blockedM3) !== 0;

		requiredM0 = 0;
		requiredM1 = 0;
		requiredM2 = 0;
		requiredM3 = 0;
		missingRequiredIngredient = false;
		for (const id of requiredIngredients) {
			const idx = ingredientBit.get(id);
			if (idx === undefined) {
				missingRequiredIngredient = true;
				continue;
			}
			if (idx < 30) {
				requiredM0 |= 1 << idx;
			} else if (idx < 60) {
				requiredM1 |= 1 << (idx - 30);
			} else if (idx < 90) {
				requiredM2 |= 1 << (idx - 60);
			} else {
				requiredM3 |= 1 << (idx - 90);
			}
		}
		hasRequiredIngredients = (requiredM0 | requiredM1 | requiredM2 | requiredM3) !== 0;

		blockedRecipeFlags.fill(0);
		hasBlockedRecipes = false;
		for (const id of blockedRecipes) {
			const list = recipeIndicesById.get(id);
			if (list) {
				hasBlockedRecipes = true;
				for (let i = 0; i < list.length; i++) {
					blockedRecipeFlags[list[i]] = 1;
				}
			}
		}
		requiredRecipeFlags.fill(0);
		requiredRecipeIdx = -1;
		if (requiredRecipe !== null) {
			const list = recipeIndicesById.get(requiredRecipe);
			if (list && list.length === 1) {
				requiredRecipeIdx = list[0];
			} else if (list) {
				for (let i = 0; i < list.length; i++) {
					requiredRecipeFlags[list[i]] = 1;
				}
			}
		}
	};
	syncCaches();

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
			syncCaches();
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
			syncCaches();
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
			syncCaches();
		},
		toggleRecipeExclusion(id: string) {
			requiredRecipe = null;
			blockedRecipes.has(id) ? blockedRecipes.delete(id) : blockedRecipes.add(id);
			syncCaches();
		},
		matches(row: FilterTaggedRow) {
			if (useBitmasks) {
				const rIdx = row[FILTER_RECIPE];
				if (rIdx !== undefined) {
					if (requiredRecipe !== null) {
						if (requiredRecipeIdx >= 0) {
							if (rIdx !== requiredRecipeIdx) {
								return false;
							}
						} else if (requiredRecipeFlags[rIdx] === 0) {
							return false;
						}
					}
					if (hasBlockedRecipes && blockedRecipeFlags[rIdx] !== 0) {
						return false;
					}
					if (missingRequiredIngredient) {
						return false;
					}
					if (
						hasBlockedIngredients &&
						((row[FILTER_M0]! & blockedM0) |
							(row[FILTER_M1]! & blockedM1) |
							(row[FILTER_M2]! & blockedM2) |
							(row[FILTER_M3]! & blockedM3)) !==
							0
					) {
						return false;
					}
					if (
						hasRequiredIngredients &&
						((row[FILTER_M0]! & requiredM0) !== requiredM0 ||
							(row[FILTER_M1]! & requiredM1) !== requiredM1 ||
							(row[FILTER_M2]! & requiredM2) !== requiredM2 ||
							(row[FILTER_M3]! & requiredM3) !== requiredM3)
					) {
						return false;
					}
					return true;
				}
			}

			const { recipe, ingredients } = row;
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
			const reqLen = requiredIngredientKeys.length;
			if (reqLen > 0) {
				for (let r = 0; r < reqLen; r++) {
					const id = requiredIngredientKeys[r];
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
