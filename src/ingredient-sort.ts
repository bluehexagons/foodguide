import { itemName } from './strings.js';
import type { GuideItem, Stat, StatMultipliers, ModifyItem } from './models.js';
import { compareItemNames, compareLocalizedNames, sortByItemName } from './table-sort.js';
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
	if (sorted.length <= 1) {
		return sorted;
	}
	const context = { statMultipliers, modifyItem, modeMask };

	switch (sortType) {
		case 'auto': {
			const query = search.trim().toLowerCase();
			if (!query) {
				sortByItemName(sorted);
				return sorted;
			}
			const stat = query.match(/^tag:\s*(health|hunger|sanity)$/)?.[1] as Stat | undefined;
			if (stat) {
				return sortIngredients(items, stat, context);
			}
			const name = /^(tagnot|tag|recipe|ingredient)(?::| )/.test(query)
				? ''
				: query.replace(/^[*~]/, '').replaceAll('_', ' ');
			if (!name) {
				return sorted.sort(
					(a, b) => (b.match ?? 0) - (a.match ?? 0) || compareItemNames(a, b),
				);
			}
			const exact = new Map<T, number>();
			for (let i = 0; i < sorted.length; i++) {
				const item = sorted[i];
				exact.set(
					item,
					item.lowerName === name || itemName(item).toLowerCase() === name ? 1 : 0,
				);
			}
			return sorted.sort(
				(a, b) =>
					exact.get(b)! - exact.get(a)! ||
					(b.match ?? 0) - (a.match ?? 0) ||
					compareItemNames(a, b),
			);
		}
		case 'health':
		case 'hunger':
		case 'sanity': {
			const stats = new Map<T, number>();
			const names = new Map<T, string>();
			for (let i = 0; i < sorted.length; i++) {
				const item = sorted[i];
				stats.set(item, adjustedStat(item, sortType, context) || 0);
				names.set(item, itemName(item));
			}
			return sorted.sort(
				(a, b) =>
					stats.get(b)! - stats.get(a)! ||
					compareLocalizedNames(names.get(a)!, names.get(b)!),
			);
		}
		case 'perish': {
			const names = new Map<T, string>();
			for (let i = 0; i < sorted.length; i++) {
				const item = sorted[i];
				names.set(item, itemName(item));
			}
			return sorted.sort(
				(a, b) =>
					(a.perish || 999999) - (b.perish || 999999) ||
					compareLocalizedNames(names.get(a)!, names.get(b)!),
			);
		}
		case 'name': {
			const names = new Map<T, string>();
			for (let i = 0; i < sorted.length; i++) {
				const item = sorted[i];
				names.set(item, itemName(item));
			}
			return sorted.sort((a, b) => compareLocalizedNames(names.get(a)!, names.get(b)!));
		}
		default:
			return sorted;
	}
};
