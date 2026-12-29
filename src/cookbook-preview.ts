import { characters, defaultStatMultipliers, dlcOptions, gameVersions } from './constants.js';
import { food } from './food.js';
import { createFoodSelectionResolver } from './food-selection.js';
import {
	calculateCharMask,
	calculateModeMask,
	getActiveMultipliers,
	getCharacterFoodModifiers,
	matchesMode,
} from './mode-utils.js';
import type { Food, IngredientNames, IngredientTags, Recipe } from './models.js';
import type { CookbookDish } from './personal-data.js';
import { recipes } from './recipes.js';
import { accumulateIngredients } from './utils.js';

export interface CookbookPreview {
	ingredients: Food[];
	recipes: Recipe[];
}

const resolveIngredient = createFoodSelectionResolver(food);

/** Recalculate saved dishes without changing the active Simulator or storing stale recipes. */
export function previewCookbookDish(
	dish: Pick<CookbookDish, 'ingredients' | 'selection'>,
): CookbookPreview {
	const selection = dish.selection;
	const mode = calculateModeMask(
		selection.version,
		selection.dlc,
		selection.character,
		gameVersions,
		dlcOptions,
		characters,
	);
	const character = calculateCharMask(
		selection.character,
		selection.version,
		selection.dlc,
		characters,
	);
	const ingredients: Food[] = [];
	for (let i = 0; i < dish.ingredients.length; i++) {
		const item = resolveIngredient(dish.ingredients[i], mode, character);
		if (item && !item.uncookable) {
			ingredients.push(item);
		}
	}
	if (ingredients.length !== 4) {
		return { ingredients, recipes: [] };
	}
	const names: IngredientNames = {};
	const tags: IngredientTags = {};
	accumulateIngredients(
		ingredients,
		names,
		tags,
		getActiveMultipliers(
			selection.version,
			selection.dlc,
			selection.character,
			characters,
			defaultStatMultipliers,
		),
		{
			modifyItem: getCharacterFoodModifiers(selection.character, characters).modifyItem,
			modeMask: mode,
		},
	);
	let highest = Number.NEGATIVE_INFINITY;
	const winners: Recipe[] = [];
	for (let i = 0; i < recipes.length; i++) {
		const recipe = recipes[i];
		if (
			recipe.priority >= highest &&
			matchesMode(recipe.modeMask, mode, recipe.charMask, character) &&
			recipe.test(null, names, tags)
		) {
			if (recipe.priority > highest) {
				highest = recipe.priority;
				winners.length = 0;
			}
			winners.push(recipe);
		}
	}
	return { ingredients, recipes: winners };
}
