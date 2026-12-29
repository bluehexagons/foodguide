import type {
	BestStat,
	CalculatorOptions,
	Food,
	RecipeData,
	AnalysisResult,
	AnalysisProgress,
	Recipe,
	Requirement,
	IngredientNames,
	IngredientTags,
	GuideItem,
	ItemModifiers,
	ModifyItem,
	Stat,
} from './models.js';
interface AnalyzerOptions extends CalculatorOptions {
	onRecipeData?: (data: RecipeData) => void;
	schedule?: (callback: () => void, delay: number) => number;
	cancelSchedule?: (id: number) => void;
	now?: () => number;
	desiredBlockTime?: number;
}
import { recipes } from './recipes.js';
import { matchesMode } from './mode-utils.js';
import { countCombinations } from './recipe-calculator.js';
import { numericTags } from './utils.js';

/** Own numeric/boolean fields on Food that are metadata or stats, never cooking tags. */
const nonCookingTagKeys = new Set([
	'health',
	'hunger',
	'sanity',
	'bestHealth',
	'bestHunger',
	'bestSanity',
	'perish',
	'modeMask',
	'charMask',
	'match',
	'stack',
	'drytime',
	'temperature',
	'temperatureduration',
	'ismeat',
	'isveggie',
	'isfruit',
	'isfrozen',
	'isbone',
	'cooked',
	'rackdried',
	'ideal',
	'skip',
	'defaultExclude',
	'uncookable',
	'ingredient',
	'vanilla',
	'giants',
	'shipwrecked',
	'hamlet',
	'together',
	'warly',
	'warlydst',
]);

interface PreparedItem {
	item: Food;
	id: string;
	bestHealth: number;
	bestHunger: number;
	bestSanity: number;
	tagKeys: string[];
	tagValues: number[];
}

interface CompiledRecipe {
	recipe: Recipe;
	priority: number;
	fullMask: number;
	itemMasks: Uint16Array;
	canCover: Uint8Array;
}

/** Extract positive OR-atom alternatives from a requirement subtree when purely disjunctive. */
function extractOrAtoms(requirement: Requirement): Requirement[] | null {
	if (requirement.cancel || requirement.operator === 'not' || requirement.operator === 'and') {
		return null;
	}
	if (requirement.operator === 'or') {
		if (!requirement.item1 || !requirement.item2) {
			return null;
		}
		const left = extractOrAtoms(requirement.item1);
		const right = extractOrAtoms(requirement.item2);
		return left && right ? [...left, ...right] : null;
	}
	return requirement.name || requirement.tag ? [requirement] : null;
}

/** Extract necessary positive clauses (each an OR-group of atomic requirements). */
function extractPositiveClauses(requirement: Requirement): Requirement[][] | null {
	if (requirement.cancel || requirement.operator === 'not') {
		return null;
	}
	if (requirement.operator === 'and') {
		if (!requirement.item1 || !requirement.item2) {
			return null;
		}
		const left = extractPositiveClauses(requirement.item1);
		const right = extractPositiveClauses(requirement.item2);
		if (left && right) {
			return [...left, ...right];
		}
		return left || right;
	}
	if (requirement.operator === 'or') {
		const atoms = extractOrAtoms(requirement);
		return atoms ? [atoms] : null;
	}
	return requirement.name || requirement.tag ? [[requirement]] : null;
}

const recipeClausesCache = new WeakMap<Recipe, Requirement[][]>();
function getRecipeClauses(recipe: Recipe): Requirement[][] {
	let cached = recipeClausesCache.get(recipe);
	if (!cached) {
		cached = [];
		for (const req of recipe.requirements) {
			const clauses = extractPositiveClauses(req);
			if (clauses) {
				for (const clause of clauses) {
					if (cached.length < 15) {
						cached.push(clause);
					}
				}
			}
		}
		recipeClausesCache.set(recipe, cached);
	}
	return cached;
}

const defaultNow = () => performance.now();

/**
 * Creates the batched recipe-combination analyzer used by the statistics UI.
 *
 * Mode and multiplier state is captured when an analysis starts, ensuring a
 * run cannot mix settings if the user changes modes while it is in progress.
 */
export const createRecipeAnalyzer = ({
	getModeMask,
	getCharMask,
	getStatMultipliers,
	getItemModifiers,
	onRecipeData,
	schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
	cancelSchedule = timeoutId => globalThis.clearTimeout(timeoutId),
	now,
	desiredBlockTime = 16,
}: AnalyzerOptions) => {
	const customNow = now !== undefined;
	const clock = now ?? defaultNow;

	const analyze = (
		items: Food[],
		mainCallback: (result: AnalysisResult) => void,
		chunkCallback?: (progress: AnalysisProgress) => void,
		endCallback?: () => void,
	) => {
		const modeMask = getModeMask();
		const charMask = getCharMask();
		const statMultipliers = { ...getStatMultipliers() };
		const modifier = getItemModifiers?.();
		const modifiers = new Map<GuideItem, ItemModifiers>();
		// Character rules depend only on the captured configuration, not each combination.
		const modifyItem: ModifyItem | undefined = modifier
			? item => {
					let result = modifiers.get(item);
					if (!result) {
						result = modifier(item, modeMask);
						modifiers.set(item, result);
					}
					return result;
				}
			: undefined;
		const availableRecipes = recipes
			.filter(
				item =>
					!item.trash &&
					matchesMode(item.modeMask, modeMask, item.charMask, charMask) &&
					item.foodtype !== 'roughage',
			)
			.sort((a, b) => b.priority - a.priority);
		if (onRecipeData) {
			// Console compatibility arrays are derived only when someone inspects them.
			let test: RecipeData['test'] | undefined;
			let tests: RecipeData['tests'] | undefined;
			let priority: RecipeData['priority'] | undefined;
			onRecipeData({
				recipes: availableRecipes,
				get test() {
					return (test ??= availableRecipes.map(recipe => recipe.test));
				},
				get tests() {
					return (tests ??= availableRecipes.map(recipe => recipe.test.toString()));
				},
				get priority() {
					return (priority ??= availableRecipes.map(recipe => recipe.priority || 0));
				},
			});
		}

		// Precompute per-item stats and cooking tags once for the whole run.
		const itemCount = items.length;
		const names: IngredientNames = {};
		const tags: IngredientTags = {};
		const baseTags: IngredientTags = {};
		const preparedItems: PreparedItem[] = [];
		const itemNumericTags: IngredientTags[] = [];

		const computeBest = (
			item: Food,
			bestKey: BestStat,
			statKey: Stat,
			itemMods: ItemModifiers | undefined,
		): number => {
			const preparation = item[`${bestKey}Type`];
			const prepared =
				preparation === 'cooked'
					? (item.cook ?? item)
					: preparation === 'dried'
						? (item.dry ?? item)
						: item;
			const mods = prepared === item ? itemMods : modifyItem?.(prepared, modeMask);
			return (mods?.[statKey] ?? item[bestKey]) * (statMultipliers[preparation] ?? 1);
		};

		for (let i = 0; i < itemCount; i++) {
			const item = items[i];
			const itemMods = modifyItem?.(item, modeMask);
			const allNumeric = numericTags(item);
			itemNumericTags[i] = allNumeric;
			const tagKeys: string[] = [];
			const tagValues: number[] = [];
			for (const key in allNumeric) {
				if (!nonCookingTagKeys.has(key)) {
					const val = allNumeric[key];
					if (val) {
						tagKeys.push(key);
						tagValues.push(val);
						if (!(key in tags)) {
							tags[key] = 0;
							baseTags[key] = 0;
						}
					}
				}
			}
			if (!(item.id in names)) {
				names[item.id] = 0;
			}
			preparedItems[i] = {
				item,
				id: item.id,
				bestHealth: computeBest(item, 'bestHealth', 'health', itemMods),
				bestHunger: computeBest(item, 'bestHunger', 'hunger', itemMods),
				bestSanity: computeBest(item, 'bestSanity', 'sanity', itemMods),
				tagKeys,
				tagValues,
			};
		}

		// Compile per-recipe prerequisite bitmasks and drop recipes impossible for this item set.
		const compiledRecipes: CompiledRecipe[] = [];
		for (let r = 0; r < availableRecipes.length; r++) {
			const recipe = availableRecipes[r];
			const clauses = getRecipeClauses(recipe);
			const clauseCount = clauses.length;
			const fullMask = (1 << clauseCount) - 1;
			const itemMasks = new Uint16Array(itemCount);
			let unionMask = 0;
			for (let i = 0; i < itemCount; i++) {
				const item = items[i];
				const itemTags = itemNumericTags[i];
				let mask = 0;
				for (let c = 0; c < clauseCount; c++) {
					const atoms = clauses[c];
					for (let a = 0; a < atoms.length; a++) {
						if (atoms[a].test(null, item.nameObject, itemTags)) {
							mask |= 1 << c;
							break;
						}
					}
				}
				itemMasks[i] = mask;
				unionMask |= mask;
			}
			if (unionMask !== fullMask) {
				// At least one required ingredient or tag is completely absent from `items`.
				continue;
			}
			const canCover = new Uint8Array(fullMask + 1);
			canCover[0] = 1;
			for (let i = 0; i < itemCount; i++) {
				const m = itemMasks[i];
				if (m) {
					// Mark every non-empty submask of `m` as satisfiable by a single item.
					for (let sub = m; sub > 0; sub = (sub - 1) & m) {
						canCover[sub] = 1;
					}
				}
			}
			compiledRecipes.push({
				recipe,
				priority: recipe.priority,
				fullMask,
				itemMasks,
				canCover,
			});
		}

		const pendingResults: AnalysisResult[] = [];
		const total = countCombinations(itemCount);
		let checked = 0;
		let blockSize = 100;
		let paused = false;
		let cancelled = false;
		let complete = false;
		let timeoutId: number | null = null;

		// Combination indices in exact combinationGenerator order: i0 >= i1 >= i2 >= i3.
		let i0 = 0;
		let i1 = 0;
		let i2 = 0;
		let i3 = 0;
		let done = itemCount <= 0;
		let tripleInitialized = false;
		let prev1 = -1;
		let prev2 = -1;
		let prev3 = -1;
		// Parallel preallocated candidate arrays avoid per-triple object allocations.
		const maxRecipes = compiledRecipes.length;
		const candRecipes: Recipe[] = [];
		const candPriorities = new Int32Array(maxRecipes);
		const candItemMasks: Uint16Array[] = [];
		const candMissing = new Uint16Array(maxRecipes);
		let candLen = 0;
		const matches: Recipe[] = [];

		const setupTriple = () => {
			if (tripleInitialized) {
				const o1 = preparedItems[prev1];
				const o2 = preparedItems[prev2];
				const o3 = preparedItems[prev3];
				names[o1.id]--;
				names[o2.id]--;
				names[o3.id]--;
				for (let t = 0; t < o1.tagKeys.length; t++) {
					const k = o1.tagKeys[t];
					baseTags[k] = 0;
					tags[k] = 0;
				}
				for (let t = 0; t < o2.tagKeys.length; t++) {
					const k = o2.tagKeys[t];
					baseTags[k] = 0;
					tags[k] = 0;
				}
				for (let t = 0; t < o3.tagKeys.length; t++) {
					const k = o3.tagKeys[t];
					baseTags[k] = 0;
					tags[k] = 0;
				}
			}

			const p1 = preparedItems[i1];
			const p2 = preparedItems[i2];
			const p3 = preparedItems[i3];
			names[p1.id]++;
			names[p2.id]++;
			names[p3.id]++;
			for (let t = 0; t < p1.tagKeys.length; t++) {
				const k = p1.tagKeys[t];
				const v = baseTags[k] + p1.tagValues[t];
				baseTags[k] = v;
				tags[k] = v;
			}
			for (let t = 0; t < p2.tagKeys.length; t++) {
				const k = p2.tagKeys[t];
				const v = baseTags[k] + p2.tagValues[t];
				baseTags[k] = v;
				tags[k] = v;
			}
			for (let t = 0; t < p3.tagKeys.length; t++) {
				const k = p3.tagKeys[t];
				const v = baseTags[k] + p3.tagValues[t];
				baseTags[k] = v;
				tags[k] = v;
			}

			candLen = 0;
			for (let r = 0; r < compiledRecipes.length; r++) {
				const compiled = compiledRecipes[r];
				const missing =
					compiled.fullMask &
					~(compiled.itemMasks[i1] | compiled.itemMasks[i2] | compiled.itemMasks[i3]);
				if (missing === 0 || compiled.canCover[missing]) {
					candRecipes[candLen] = compiled.recipe;
					candPriorities[candLen] = compiled.priority;
					candItemMasks[candLen] = compiled.itemMasks;
					candMissing[candLen] = missing;
					candLen++;
				}
			}

			prev1 = i1;
			prev2 = i2;
			prev3 = i3;
			tripleInitialized = true;
		};

		const computeNextBlock = () => {
			timeoutId = null;
			if (paused || cancelled || complete) {
				return;
			}

			const start = clock();
			let processed = 0;
			while (!done && processed < blockSize) {
				if (!tripleInitialized || i1 !== prev1 || i2 !== prev2 || i3 !== prev3) {
					setupTriple();
				}

				const p0 = preparedItems[i0];
				const k0 = p0.tagKeys;
				const v0 = p0.tagValues;
				const k0Len = k0.length;
				names[p0.id]++;
				for (let t = 0; t < k0Len; t++) {
					const k = k0[t];
					tags[k] = baseTags[k] + v0[t];
				}

				let matchCount = 0;
				let winPriority = 0;
				for (let c = 0; c < candLen; c++) {
					const priority = candPriorities[c];
					if (matchCount > 0 && priority < winPriority) {
						break;
					}
					const missing = candMissing[c];
					if (missing !== 0 && (candItemMasks[c][i0] & missing) !== missing) {
						continue;
					}
					const recipe = candRecipes[c];
					if (recipe.test(null, names, tags)) {
						if (matchCount === 0) {
							winPriority = priority;
						}
						matches[matchCount++] = recipe;
					}
				}

				if (matchCount > 0) {
					const p1 = preparedItems[i1];
					const p2 = preparedItems[i2];
					const p3 = preparedItems[i3];
					const health = p0.bestHealth + p1.bestHealth + p2.bestHealth + p3.bestHealth;
					const hunger = p0.bestHunger + p1.bestHunger + p2.bestHunger + p3.bestHunger;
					const sanity = p0.bestSanity + p1.bestSanity + p2.bestSanity + p3.bestSanity;
					const ingredients = [p0.item, p1.item, p2.item, p3.item];
					const multiple = matchCount > 1;
					for (let m = 0; m < matchCount; m++) {
						pendingResults.push({
							recipe: matches[m],
							ingredients,
							tags: { health, hunger, sanity },
							multiple,
						});
					}
				}

				names[p0.id]--;
				for (let t = 0; t < k0Len; t++) {
					const k = k0[t];
					tags[k] = baseTags[k];
				}

				checked++;
				processed++;

				// Advance (i0, i1, i2, i3) in exact combinationGenerator order.
				if (++i0 >= itemCount) {
					if (++i1 < itemCount) {
						i0 = i1;
					} else if (++i2 < itemCount) {
						i1 = i2;
						i0 = i2;
					} else if (++i3 < itemCount) {
						i2 = i3;
						i1 = i3;
						i0 = i3;
					} else {
						done = true;
						break;
					}
				}

				if ((customNow || (processed & 63) === 0) && clock() - start >= desiredBlockTime) {
					break;
				}
			}

			for (let r = 0; r < pendingResults.length; r++) {
				mainCallback(pendingResults[r]);
			}
			// The consumer owns delivered results; retain only the current batch here.
			pendingResults.length = 0;
			if (cancelled) {
				return;
			}

			const elapsed = Math.max(1, clock() - start);
			// Cap growth and retain a clock-independent bound on each batch.
			blockSize = Math.max(
				1,
				Math.min(
					50_000,
					blockSize * 2,
					Math.floor((desiredBlockTime / elapsed) * processed),
				),
			);

			chunkCallback?.({ checked, total });
			if (cancelled) {
				return;
			}

			if (!done) {
				if (!paused) {
					timeoutId = schedule(computeNextBlock, 0);
				}
			} else {
				complete = true;
				paused = false;
				endCallback?.();
			}
		};

		computeNextBlock();

		return {
			pause: () => {
				if (cancelled || complete) {
					return;
				}
				paused = true;
				if (timeoutId !== null) {
					cancelSchedule(timeoutId);
					timeoutId = null;
				}
			},
			resume: () => {
				if (paused && !cancelled && !complete) {
					paused = false;
					computeNextBlock();
				}
			},
			cancel: () => {
				if (cancelled || complete) {
					return;
				}
				cancelled = true;
				paused = false;
				pendingResults.length = 0;
				if (timeoutId !== null) {
					cancelSchedule(timeoutId);
					timeoutId = null;
				}
			},
			isPaused: () => paused,
			isCancelled: () => cancelled,
			isComplete: () => complete,
		};
	};

	return { analyze };
};
