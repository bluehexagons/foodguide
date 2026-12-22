import { itemName } from './strings.js';
import type { GuideItem, Stat, StatMultipliers, ModifyItem } from './models.js';
import { compareItemNames, compareLocalizedNames } from './table-sort.js';
import { adjustedStat } from './food-stats.js';

/**
 * Returns a separately sorted ingredient list for the picker controls.
 *
 * Character-specific stat modifiers are applied so the picker order matches
 * the values shown in food tables.
 */
export const sortIngredients = <T extends GuideItem>(
	items: T[],
	sortType: string,
	{
		statMultipliers,
		modifyItem,
		modeMask,
		search = '',
	}: {
		statMultipliers: StatMultipliers;
		modifyItem: ModifyItem;
		modeMask: number;
		search?: string;
	},
): T[] => {
	const sorted = [...items];
	const statValue = (item: T, stat: Stat) =>
		adjustedStat(item, stat, { statMultipliers, modifyItem, modeMask }) || 0;
	const byName = (a: T, b: T) => compareLocalizedNames(itemName(a), itemName(b));

	switch (sortType) {
		case 'auto': {
			const query = search.trim().toLowerCase();
			const stat = query.match(/^tag:\s*(health|hunger|sanity)$/)?.[1] as Stat | undefined;
			if (stat) {
				return sortIngredients(items, stat, { statMultipliers, modifyItem, modeMask });
			}
			const name = /^(tagnot|tag|recipe|ingredient)(?::| )/.test(query)
				? ''
				: query.replace(/^[*~]/, '').replaceAll('_', ' ');
			return sorted.sort(
				(a, b) =>
					Number(
						Boolean(name) &&
							(b.lowerName === name || itemName(b).toLowerCase() === name),
					) -
						Number(
							Boolean(name) &&
								(a.lowerName === name || itemName(a).toLowerCase() === name),
						) ||
					(query ? (b.match ?? 0) - (a.match ?? 0) : 0) ||
					compareItemNames(a, b),
			);
		}
		case 'health':
		case 'hunger':
		case 'sanity':
			return sorted.sort(
				(a, b) => statValue(b, sortType) - statValue(a, sortType) || byName(a, b),
			);
		case 'perish':
			return sorted.sort(
				(a, b) => (a.perish || 999999) - (b.perish || 999999) || byName(a, b),
			);
		case 'name':
			return sorted.sort(byName);
		default:
			return sorted;
	}
};
