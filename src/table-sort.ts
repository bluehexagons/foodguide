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
	const simpleKeyIds = new Map<string, number>();
	const compositeKeyIds = new Map<string, number>();
	const representatives: { id: number; row: T }[] = [];
	const rowKeyIds = new Uint32Array(count);
	for (let i = 0; i < count; i++) {
		const row = dataset[summaryRows + i];
		let id: number | undefined;
		if (!row.basename && !row.raw) {
			const name = row.name || '';
			id = simpleKeyIds.get(name);
			if (id === undefined) {
				id = representatives.length;
				simpleKeyIds.set(name, id);
				representatives.push({ id, row });
			}
		} else {
			const key = `${row.basename || ''}\0${row.raw ? '1' : '0'}\0${row.name || ''}`;
			id = compositeKeyIds.get(key);
			if (id === undefined) {
				id = representatives.length;
				compositeKeyIds.set(key, id);
				representatives.push({ id, row });
			}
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

/**
 * Stable O(n) rank counting sort for large numeric datasets with bounded distinct values.
 * Returns false to fall back to comparison sort if distinct values exceed 16,383.
 */
function sortNumericByRank<T extends SortRow>(
	dataset: T[],
	sortBy: string,
	summaryRows: number,
	invert: boolean,
): boolean {
	const count = dataset.length - summaryRows;
	// Reserve ID 0 for NaN so missing/non-numeric rows always sort last with no scatter branch.
	// Fast-path multiples of 1/32 in [-1024, 1023.96875] without Map float hashing.
	const fastIds = new Uint16Array(65536);
	const valIds = new Map<number, number>();
	const uniqueVals = [NaN];
	const rowIds = new Uint16Array(count);
	for (let i = 0; i < count; i++) {
		const raw = (dataset[summaryRows + i] as Record<string, unknown>)[sortBy];
		let value = typeof raw === 'number' ? raw : Number(raw);
		if (value !== value) {
			rowIds[i] = 0;
			continue;
		}
		const scaled = value * 32;
		if (scaled >= -32768 && scaled <= 32767 && scaled === (scaled | 0)) {
			const slot = (scaled + 32768) | 0;
			let id = fastIds[slot];
			if (id === 0) {
				id = uniqueVals.length;
				if (id >= 16384) {
					return false;
				}
				fastIds[slot] = id;
				uniqueVals.push(value === 0 ? 0 : value);
			}
			rowIds[i] = id;
		} else {
			if (value === 0) {
				value = 0;
			}
			let id = valIds.get(value);
			if (id === undefined) {
				id = uniqueVals.length;
				if (id >= 16384) {
					return false;
				}
				valIds.set(value, id);
				uniqueVals.push(value);
			}
			rowIds[i] = id;
		}
	}
	const finiteCount = uniqueVals.length - 1;
	const order: number[] = [];
	for (let id = 1; id <= finiteCount; id++) {
		order.push(id);
	}
	order.sort((a, b) => {
		const left = uniqueVals[a];
		const right = uniqueVals[b];
		return left === right ? 0 : left < right ? (invert ? -1 : 1) : invert ? 1 : -1;
	});
	const ranks = new Uint16Array(uniqueVals.length);
	for (let r = 0; r < finiteCount; r++) {
		ranks[order[r]] = r;
	}
	ranks[0] = finiteCount;
	const numBuckets = finiteCount + 1;
	const bucketCounts = new Uint32Array(numBuckets);
	for (let i = 0; i < count; i++) {
		bucketCounts[ranks[rowIds[i]]]++;
	}
	const offsets = new Uint32Array(numBuckets);
	let total = 0;
	for (let r = 0; r < numBuckets; r++) {
		offsets[r] = total;
		total += bucketCounts[r];
	}
	const sorted: T[] = [];
	sorted.length = count;
	for (let i = 0; i < count; i++) {
		sorted[offsets[ranks[rowIds[i]]]++] = dataset[summaryRows + i];
	}
	for (let i = 0; i < count; i++) {
		dataset[summaryRows + i] = sorted[i];
	}
	return true;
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

	// Large numeric datasets (e.g., analyzer results) have few distinct values; use stable counting sort.
	if (count >= 256 && sortNumericByRank(dataset, sortBy, summaryRows, invert)) {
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
