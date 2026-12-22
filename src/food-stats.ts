import type { Food, GuideItem, ModifyItem, Stat, StatMultipliers } from './models.js';

export interface StatContext {
	statMultipliers: StatMultipliers;
	modifyItem: ModifyItem;
	modeMask: number;
}

/** A stat as the selected character gets it, or NaN when the item has no such stat. */
export const adjustedStat = (
	item: GuideItem,
	key: Stat,
	{ statMultipliers, modifyItem, modeMask }: StatContext,
): number =>
	(modifyItem(item, modeMask)[key] ?? item[key] ?? NaN) *
	(statMultipliers[item.preparationType] ?? 1);

/** Compare adjusted values: character rules can add or remove a cooking change. */
export const cookedStatChange = (item: Food, key: Stat, context: StatContext): number => {
	if (!item.cook) {
		return 0;
	}
	const change =
		(adjustedStat(item.cook, key, context) || 0) - (adjustedStat(item, key, context) || 0);
	// Multipliers leave tiny binary remainders that would round down to the next fraction.
	return Math.round(change * 1e6) / 1e6;
};
