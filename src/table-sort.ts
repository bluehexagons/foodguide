import { localizedName, getLocale } from './strings.js';
export type SortRow = { name?: string; basename?: string; raw?: unknown };
/** A union row may have columns that occur on only one of its variants. */
export type TableSortKey<T> = Extract<T extends unknown ? keyof T : never, string>;

let collatorLocale: string;
let collator: Intl.Collator;

/** Custom locale tags may not be recognized by Intl; retain usable name sorting. */
export function compareLocalizedNames(left: string, right: string): number {
	const locale = getLocale();
	if (collatorLocale !== locale) {
		try {
			collator = new Intl.Collator(locale);
		} catch {
			collator = new Intl.Collator('en');
		}
		collatorLocale = locale;
	}
	return collator.compare(left, right);
}

const localizedSortName = (name: string) => {
	if (!name.endsWith('.')) {
		return localizedName(name);
	}
	let end = name.length;
	while (end > 0 && name.charCodeAt(end - 1) === 46) {
		end--;
	}
	return localizedName(name.slice(0, end)) + name.slice(end);
};

export function compareItemNames(a: SortRow, b: SortRow): number {
	const left = localizedSortName(a.basename || a.name || '');
	const right = localizedSortName(b.basename || b.name || '');
	if (left !== right) {
		return getLocale() === 'en' ? (left > right ? 1 : -1) : compareLocalizedNames(left, right);
	}
	// Raw forms precede cooked siblings; names consistently order other variants.
	const preparationOrder = Number(Boolean(a.raw)) - Number(Boolean(b.raw));
	if (preparationOrder !== 0) {
		return preparationOrder;
	}
	const leftName = localizedName(a.name || '');
	const rightName = localizedName(b.name || '');
	return leftName === rightName
		? 0
		: getLocale() === 'en'
			? leftName > rightName
				? 1
				: -1
			: compareLocalizedNames(leftName, rightName);
}

/** Sort rows in place by localized item name, preserving summary rows and tie order. */
export function sortByItemName<T extends SortRow>(
	dataset: T[],
	{ summaryRows = 0, invert = false }: { summaryRows?: number; invert?: boolean } = {},
): void {
	const count = dataset.length - summaryRows;
	if (count <= 1) {
		return;
	}
	// Small collections have mostly unique names; sort directly without rank-table overhead.
	if (count < 256) {
		const direction = invert ? -1 : 1;
		const slice = summaryRows > 0 ? dataset.slice(summaryRows) : dataset;
		slice.sort((a, b) => direction * compareItemNames(a, b));
		if (summaryRows > 0) {
			for (let i = 0; i < slice.length; i++) {
				dataset[summaryRows + i] = slice[i];
			}
		}
		return;
	}
	// Deduplicate name tuples, sort only unique representatives, then stable counting-sort.
	const keyIds = new Map<string, number>();
	const representatives: { id: number; row: T }[] = [];
	const rowKeyIds = new Uint32Array(count);
	for (let i = 0; i < count; i++) {
		const row = dataset[summaryRows + i];
		const key = `${row.basename || ''}\0${row.raw ? '1' : '0'}\0${row.name || ''}`;
		let id = keyIds.get(key);
		if (id === undefined) {
			id = representatives.length;
			keyIds.set(key, id);
			representatives.push({ id, row });
		}
		rowKeyIds[i] = id;
	}
	representatives.sort((a, b) => compareItemNames(a.row, b.row));
	// Assign identical ranks to entries that compare equal so ties preserve input order.
	const ranks = new Uint32Array(representatives.length);
	let maxRank = 0;
	ranks[representatives[0].id] = 0;
	for (let i = 1; i < representatives.length; i++) {
		if (compareItemNames(representatives[i - 1].row, representatives[i].row) !== 0) {
			maxRank++;
		}
		ranks[representatives[i].id] = maxRank;
	}
	if (invert) {
		for (let i = 0; i < ranks.length; i++) {
			ranks[i] = maxRank - ranks[i];
		}
	}
	const bucketCounts = new Uint32Array(maxRank + 1);
	for (let i = 0; i < count; i++) {
		bucketCounts[ranks[rowKeyIds[i]]]++;
	}
	const offsets = new Uint32Array(maxRank + 1);
	let total = 0;
	for (let r = 0; r <= maxRank; r++) {
		offsets[r] = total;
		total += bucketCounts[r];
	}
	const sorted: T[] = [];
	sorted.length = count;
	for (let i = 0; i < count; i++) {
		const rank = ranks[rowKeyIds[i]];
		sorted[offsets[rank]++] = dataset[summaryRows + i];
	}
	for (let i = 0; i < count; i++) {
		dataset[summaryRows + i] = sorted[i];
	}
}

/** Sort the shared dataset in place, keeping summary rows above the results. */
export function sortTableRows<T extends SortRow>(
	dataset: T[],
	sortBy: TableSortKey<T>,
	{
		summaryRows = 0,
		invert = false,
		numericValue,
	}: {
		summaryRows?: number;
		invert?: boolean;
		numericValue?: (item: T, key: TableSortKey<T>) => number | undefined;
	} = {},
): void {
	const count = dataset.length - summaryRows;
	if (count <= 1) {
		return;
	}
	if (sortBy === 'name') {
		sortByItemName(dataset, { summaryRows, invert });
		return;
	}

	const direction = invert ? -1 : 1;
	if (numericValue) {
		const values = new Map<T, number>();
		for (let i = summaryRows; i < dataset.length; i++) {
			const row = dataset[i];
			if (!values.has(row)) {
				values.set(row, Number(numericValue(row, sortBy)));
			}
		}
		const slice = summaryRows > 0 ? dataset.slice(summaryRows) : dataset;
		slice.sort((a, b) => {
			const left = values.get(a)!;
			const right = values.get(b)!;
			if (left !== left) {
				return right !== right ? 0 : 1;
			}
			if (right !== right) {
				return -1;
			}
			return direction * (right - left);
		});
		if (summaryRows > 0) {
			for (let i = 0; i < slice.length; i++) {
				dataset[summaryRows + i] = slice[i];
			}
		}
		return;
	}

	const slice = summaryRows > 0 ? dataset.slice(summaryRows) : dataset;
	slice.sort((a, b) => {
		// The column key is checked against T; absent union fields become NaN.
		const rawLeft = (a as Record<string, unknown>)[sortBy];
		const rawRight = (b as Record<string, unknown>)[sortBy];
		const left = typeof rawLeft === 'number' ? rawLeft : Number(rawLeft);
		const right = typeof rawRight === 'number' ? rawRight : Number(rawRight);
		if (left !== left) {
			return right !== right ? 0 : 1;
		}
		if (right !== right) {
			return -1;
		}
		return direction * (right - left);
	});
	if (summaryRows > 0) {
		for (let i = 0; i < slice.length; i++) {
			dataset[summaryRows + i] = slice[i];
		}
	}
}
