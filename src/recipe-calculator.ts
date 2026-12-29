import type {
	Food,
	Recipe,
	GuideItem,
	CalculatorOptions,
	Requirement,
	IngredientNames,
	IngredientTags,
	SummaryRow,
	CalculatorRow,
} from './models.js';
import { compareItemNames, sortByItemName } from './table-sort.js';
import { food } from './food.js';
import { recipes } from './recipes.js';
import { excludesMode, matchesMode } from './mode-utils.js';
import { accumulateIngredients, numericTags } from './utils.js';
import { getLocale, itemName } from './strings.js';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const normalizeName = (value: string) =>
	value.toLowerCase().replaceAll('_', ' ').normalize('NFD').replace(/\p{M}/gu, '');
let cachedSearchLocale = '';
let searchNamesCache = new WeakMap<GuideItem, string[]>();
const searchNames = (item: GuideItem): string[] => {
	const locale = getLocale();
	if (cachedSearchLocale !== locale) {
		cachedSearchLocale = locale;
		searchNamesCache = new WeakMap();
	}
	let cached = searchNamesCache.get(item);
	if (!cached) {
		const canonical = normalizeName(item.name);
		const localized = itemName(item);
		const normalizedLocalized = localized === item.name ? canonical : normalizeName(localized);
		const id = normalizeName(item.id);
		cached =
			normalizedLocalized === canonical
				? id === canonical
					? [canonical]
					: [canonical, id]
				: [canonical, normalizedLocalized, id];
		searchNamesCache.set(item, cached);
	}
	return cached;
};
export const matchesNameFragment = (item: GuideItem, query: string) => {
	const fragment = normalizeName(query.trim());
	if (!fragment) {
		return true;
	}
	const labels = searchNames(item);
	for (let i = 0; i < labels.length; i++) {
		if (labels[i].includes(fragment)) {
			return true;
		}
	}
	return false;
};
const hasName = (item: GuideItem, name: string) => searchNames(item).includes(name);

function findActiveName<T extends GuideItem>(
	collection: { filter: (predicate: (item: T) => unknown) => T[] },
	name: string,
	modeMask: number,
	charMask: number,
): T | undefined {
	const available = collection
		.filter(item => matchesMode(item.modeMask, modeMask, item.charMask, charMask))
		.reverse();
	const normalized = normalizeName(name);
	return (
		available.find(item => item.lowerName === name) ??
		available.find(item => hasName(item, normalized))
	);
}

const compareByMatch = (a: GuideItem, b: GuideItem) => b.match - a.match || compareItemNames(a, b);

const requirementMatchesItem = (requirements: Requirement[], item: Food) => {
	let failed = true;
	const tags = numericTags(item);

	for (const requirement of requirements) {
		const result = requirement.test(null, item.nameObject, tags);
		if (requirement.cancel) {
			if (!result) {
				return false;
			}
		} else if (result) {
			failed = false;
		}
	}

	return !failed;
};

/**
 * Creates the recipe and ingredient search helpers used by the browser UI.
 *
 * State is supplied through getters so changing the selected mode, character,
 * or stat multipliers does not require rebuilding the calculator.
 */
export const createRecipeCalculator = ({
	getModeMask,
	getCharMask,
	getStatMultipliers,
	getItemModifiers,
}: CalculatorOptions) => {
	const matchingNames = <T extends GuideItem>(
		collection: { filter: (predicate: (item: T) => unknown) => T[] },
		search: string,
		includeUncookable = false,
	) => {
		let name = search.trim().toLowerCase();
		const modeMask = getModeMask();
		const charMask = getCharMask();
		let matches = collection.filter(element => {
			const allowed =
				(includeUncookable || !element.uncookable) &&
				!excludesMode(element.modeMask, modeMask, element.charMask, charMask);
			if (!allowed) {
				element.match = 0;
			}
			return allowed;
		});

		const specialSearch = name.match(/^(tagnot|tag|recipe|ingredient)(?::| ) */);
		if (specialSearch) {
			const [, searchType] = specialSearch;
			const value = name.slice(specialSearch[0].length);

			if (searchType === 'tag' || searchType === 'tagnot') {
				matches = matches.filter(element => {
					element.match = Number(numericTags(element)[value]) || 0;
					return searchType === 'tag' ? element.match : !element.match;
				});
			} else if (searchType === 'recipe') {
				const recipe = findActiveName(recipes, value, modeMask, charMask);
				if (!recipe) {
					return [];
				}
				matches = matches.filter(element => {
					element.match =
						'nameObject' in element &&
						requirementMatchesItem(recipe.requirements, element)
							? 1
							: 0;
					return element.match;
				});
			} else {
				const ingredient = findActiveName(food, value, modeMask, charMask);
				if (!ingredient) {
					return [];
				}
				matches = matches.filter(recipe => {
					recipe.match =
						'requirements' in recipe &&
						requirementMatchesItem(recipe.requirements, ingredient)
							? 1
							: 0;
					return recipe.match;
				});
			}

			return matches.sort(compareByMatch);
		}

		name = normalizeName(name);
		if (!name) {
			for (let i = 0; i < matches.length; i++) {
				matches[i].match = 3;
			}
			sortByItemName(matches);
			return matches;
		}
		if (name.startsWith('*')) {
			name = name.slice(1);
			return matches
				.filter(element => {
					element.match = hasName(element, name) ? 1 : 0;
					return element.match;
				})
				.sort(compareByMatch);
		}

		if (name.startsWith('~')) {
			name = name.slice(1);
			return matches
				.filter(element => {
					element.match =
						hasName(element, name) ||
						('raw' in element && element.raw && hasName(element.raw, name)) ||
						('cook' in element && element.cook && hasName(element.cook, name))
							? 1
							: 0;
					return element.match;
				})
				.sort(compareByMatch);
		}

		const escapedName = escapeRegExp(name);
		const wordStarts = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapedName}`, 'u');
		const anywhere = new RegExp([...name].map(escapeRegExp).join('.*'), 'u');

		return matches
			.filter(element => {
				const labels = searchNames(element);
				if (labels.includes(name)) {
					element.match = 4;
				} else if (
					labels.some(label => label.startsWith(name)) ||
					('raw' in element &&
						element.raw &&
						searchNames(element.raw).some(label => label.startsWith(name)))
				) {
					element.match = 3;
				} else if (labels.some(label => wordStarts.test(label) || label.includes(name))) {
					element.match = 2;
				} else if (labels.some(label => anywhere.test(label))) {
					element.match = 1;
				} else {
					element.match = 0;
				}
				return element.match;
			})
			.sort(compareByMatch);
	};

	const getSuggestions = (
		recipeList: Recipe[],
		items: (GuideItem | null)[],
		exclude?: CalculatorRow[] | null,
		itemComplete = false,
	) => {
		const names: IngredientNames = {};
		const tags: IngredientTags = {};

		recipeList.length = 0;
		accumulateIngredients(items, names, tags, getStatMultipliers(), {
			modifyItem: getItemModifiers?.(),
			modeMask: getModeMask(),
		});

		outer: for (let i = 0; i < recipes.length; i++) {
			const recipe = recipes[i];
			let valid = false;

			if (excludesMode(recipe.modeMask, getModeMask(), recipe.charMask, getCharMask())) {
				continue;
			}

			for (const requirement of recipe.requirements) {
				if (requirement.test(null, names, tags)) {
					if (!requirement.cancel) {
						valid = true;
					}
				} else if (!itemComplete && requirement.cancel) {
					continue outer;
				} else if (itemComplete && !requirement.cancel) {
					continue outer;
				}
			}

			if (valid && (!exclude || !exclude.includes(recipe))) {
				recipeList.push(recipe);
			}
		}

		return recipeList;
	};

	const recipeList: Recipe[] = [];
	const getRecipes = (items: (GuideItem | null)[]): CalculatorRow[] => {
		const names: IngredientNames = {};
		const tags: IngredientTags = {};

		recipeList.length = 0;
		accumulateIngredients(items, names, tags, getStatMultipliers(), {
			modifyItem: getItemModifiers?.(),
			modeMask: getModeMask(),
		});

		for (let i = 0; i < recipes.length; i++) {
			const recipe = recipes[i];
			if (
				matchesMode(recipe.modeMask, getModeMask(), recipe.charMask, getCharMask()) &&
				recipe.test(null, names, tags)
			) {
				recipeList.push(recipe);
			}
		}

		recipeList.sort((a, b) => b.priority - a.priority);

		const potential: SummaryRow = {
			...tags,
			hunger: tags.bestHunger || 0,
			health: tags.bestHealth || 0,
			sanity: tags.bestSanity || 0,
			img: '',
			name: 'Sum:Potential',
			priority: ' ',
			perish: 0,
			cooktime: 0,
		};

		const total: SummaryRow = {
			...tags,
			bestHunger: tags.hunger,
			bestHealth: tags.health,
			bestSanity: tags.sanity,
			img: '',
			name: 'Sum:Total',
			health: tags.health || 0,
			hunger: tags.hunger || 0,
			sanity: tags.sanity || 0,
			priority: ' ',
			perish: 0,
			cooktime: 0,
		};

		return [total, potential, ...recipeList];
	};

	return { matchingNames, getSuggestions, getRecipes };
};

/** Keep every highest-priority dish, including ties, and skip the two stat summary rows. */
export const winningRecipes = (rows: CalculatorRow[]): Recipe[] => {
	const highest = rows.reduce(
		(max, row) => (typeof row.priority === 'number' ? Math.max(max, row.priority) : max),
		Number.NEGATIVE_INFINITY,
	);
	return rows.filter((row): row is Recipe => row.priority === highest);
};

/** Unordered four-slot combinations, including repeated ingredients: C(n + 3, 4). */
export const countCombinations = (length: number): number =>
	(length * (length + 1) * (length + 2) * (length + 3)) / 24;

/**
 * Iterates over unordered four-item combinations in bounded batches.
 *
 * @returns {(batch: number) => boolean} A function that returns whether more
 * combinations remain.
 */
export const combinationGenerator = (
	length: number,
	callback: (combination: number[]) => void,
	startPos?: number[],
) => {
	const size = 4;
	const current = startPos || [0, 0, 0, 0];
	let complete = length <= 0;

	return (batch: number) => {
		if (complete) {
			return false;
		}
		while (batch--) {
			callback(current);
			if (++current[0] < length) {
				continue;
			}
			let overflow = 1;
			while (overflow < size) {
				if (++current[overflow] < length) {
					break;
				}
				overflow++;
			}
			if (overflow === size) {
				complete = true;
				return false;
			}

			let check = size;
			let max = 0;

			while (check--) {
				if (current[check] >= length) {
					current[check] = max;
				} else if (current[check] > max) {
					max = current[check];
				}
			}
		}

		return true;
	};
};
