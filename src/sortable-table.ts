import type { TextParams } from './models.js';
import {
	createTablePagination,
	createPageSizeControl,
	groupConsecutiveRows,
	pageRange,
	reconcileGroupViews,
} from './table-pagination.js';
import type { ConsecutiveGroup } from './table-pagination.js';
import type { StringKey } from './strings.js';
import type { SortRow, TableSortKey } from './table-sort.js';
import { itemName } from './strings.js';
import { sortTableRows } from './table-sort.js';
import { makeImage } from './utils.js';

export interface SortableTable extends HTMLDivElement {
	update: (scrollHighlight?: boolean) => void;
	updateFilter: () => void;
	updateLocale: () => void;
	setMaxRows: (max: number) => void;
	/** Refresh a grouped snapshot while preserving the current browsing position. */
	refresh: () => void;
	/** Release registrations and scheduled scrolling before removing the container. */
	dispose: () => void;
	updateResponsive?: () => void;
	updateAutoHide?: (labels?: string[]) => void;
}
interface TableFactoryOptions {
	translate: (key: StringKey, params?: TextParams) => string;
	translateTableLabel: (label: string) => string;
	translateTableHint: (hint: string) => string;
	translateSummaryLabel: (label: string) => string;
	localeTables: Set<SortableTable>;
	responsiveTables: Set<SortableTable>;
}
interface ColumnConfig {
	toggleable?: boolean;
	columns?: string[];
	autoHide?: string[];
}
export interface TableRowCounts {
	shown: number;
	total: number;
	groups?: { first: number; last: number; total: number };
}
export interface TableOptions<T extends SortRow> {
	captionKey: StringKey;
	/** Report visible and matching rows after rendering, excluding the empty placeholder. */
	onRender?: (counts: TableRowCounts) => void;
	/** Override the localized empty-table message for a view's current state. */
	emptyMessage?: () => string;
	headers: Record<string, TableSortKey<T> | ''>;
	dataset: T[];
	rowGenerator: (item: T) => HTMLTableRowElement;
	defaultSort: TableSortKey<T>;
	/** Resolve numeric columns using their displayed values. */
	numericValue?: (item: T, key: TableSortKey<T>) => number | undefined;
	summaryRows?: number;
	linkCallback?: (key: string, control: HTMLButtonElement) => void;
	highlightCallback?: (item: T, items: T[]) => boolean;
	filterCallback?: (item: T) => boolean;
	maxRows?: number;
	/** Group the full sorted, filtered snapshot; page groups and expanded combinations separately. */
	groupRows?: {
		key: (item: T) => string;
		toggleLabel: (item: T, count: number, expanded: boolean) => string;
		description?: () => string;
	};
	refreshControl?: { available: () => boolean; onRefresh?: () => void };
	columnConfig?: ColumnConfig;
}

const statHeaders = new Set([
	'Health',
	'Health+',
	'Hunger',
	'Hunger+',
	'Sanity',
	'Sanity+',
	'Perish',
	'Cook Time',
	'Priority',
]);

const labelFromHeader = (header: string) => header.split(':')[0];
const isNumericHeader = (header: string) =>
	statHeaders.has(header) || header.includes('Health') || header.includes('Hunger');

/**
 * Builds the shared sortable table renderer used across the guide.
 *
 * The page controller supplies labels and lifecycle registries so this module
 * remains reusable and has no page-specific state.
 */
export const createSortableTableFactory = ({
	translate,
	translateTableLabel,
	translateTableHint,
	translateSummaryLabel,
	localeTables,
	responsiveTables,
}: TableFactoryOptions) => {
	let tableSequence = 0;
	let convertFragmentLinks = false;
	const linkedFragmentCache = new WeakMap<DocumentFragment, DocumentFragment>();
	const queueIcon = (icon: HTMLSpanElement) => {
		if (icon.dataset.src) {
			makeImage.queue(icon, icon.dataset.src);
		}
	};
	const convertLinksToButtons = (fragment: DocumentFragment) => {
		for (const link of fragment.querySelectorAll<HTMLElement>('span.link[data-link]')) {
			const button = document.createElement('button');
			button.type = 'button';
			for (const attribute of link.attributes) {
				button.setAttribute(attribute.name, attribute.value);
			}
			button.append(...link.childNodes);
			link.replaceWith(button);
		}
	};
	const cloneCellFragment = (fragment: DocumentFragment): DocumentFragment => {
		const loaded = makeImage.isLoaded();
		if (convertFragmentLinks) {
			if (loaded) {
				let cached = linkedFragmentCache.get(fragment);
				if (!cached) {
					if (!fragment.querySelector('span.link[data-link]')) {
						// Already built with <button class="link">; avoid double-cloning.
						Array.prototype.forEach.call(fragment.querySelectorAll('.icon'), queueIcon);
						linkedFragmentCache.set(fragment, fragment);
						return fragment.cloneNode(true) as DocumentFragment;
					}
					cached = fragment.cloneNode(true) as DocumentFragment;
					convertLinksToButtons(cached);
					Array.prototype.forEach.call(cached.querySelectorAll('.icon'), queueIcon);
					linkedFragmentCache.set(fragment, cached);
				}
				return cached.cloneNode(true) as DocumentFragment;
			}
			const clone = fragment.cloneNode(true) as DocumentFragment;
			convertLinksToButtons(clone);
			Array.prototype.forEach.call(clone.querySelectorAll('.icon'), queueIcon);
			return clone;
		}
		const clone = fragment.cloneNode(true) as DocumentFragment;
		if (!loaded) {
			Array.prototype.forEach.call(clone.querySelectorAll('.icon'), queueIcon);
		}
		return clone;
	};

	const cells = (cellType: 'td' | 'th', ...values: (string | number | Node)[]) => {
		const row = document.createElement('tr');

		for (const cell of values) {
			const td = document.createElement(cellType);

			if (cell instanceof DocumentFragment) {
				td.appendChild(cloneCellFragment(cell));
			} else if (cell instanceof Element) {
				td.appendChild(cell);
			} else {
				const text = String(cell);
				if (text.startsWith('img/')) {
					const colon = text.indexOf(':');
					const url = colon === -1 ? text : text.slice(0, colon);
					const title = colon === -1 ? text : text.slice(colon + 1);
					const image = makeImage(url);
					image.title = title;
					td.appendChild(image);
				} else {
					td.appendChild(document.createTextNode(text));
					const trimmed = text.trim();
					if (trimmed === '' || /^[+-]?\d/.test(trimmed)) {
						td.classList.add('numeric-cell');
					}
				}
			}

			row.appendChild(td);
		}

		return row;
	};

	const fandomHref = (name: string, label = name) => {
		if (name && name.startsWith('Sum:')) {
			return translateSummaryLabel(name.slice(name.indexOf(':') + 1));
		}

		const link = document.createElement('a');
		link.target = '_blank';
		link.rel = 'noopener';
		link.href = `https://dontstarve.wiki.gg/wiki/${name.replace(/\s/g, '_')}`;
		link.appendChild(document.createTextNode(label));
		return link;
	};

	const makeSortableTable = <T extends SortRow>({
		captionKey,
		onRender,
		emptyMessage = () => translate('tableEmpty'),
		headers,
		dataset,
		rowGenerator,
		defaultSort,
		numericValue,
		summaryRows = 0,
		linkCallback,
		highlightCallback,
		filterCallback,
		maxRows,
		groupRows,
		refreshControl,
		columnConfig,
	}: TableOptions<T>) => {
		const table = document.createElement('table');
		const tableId = `sortable-table-${++tableSequence}`;
		const expandedGroups = new Set<T>();
		const combinationPages = new Map<T, number>();
		let groupPage = 0;
		let groupPageSize = 25;
		let combinationPageSize = 25;
		let groupedSnapshot: ConsecutiveGroup<T>[] = [];
		let matchingRows = 0;
		const container = document.createElement('div') as SortableTable;
		const wrapper =
			columnConfig?.toggleable || groupRows ? document.createElement('div') : container;
		wrapper.className = 'table-scroll-wrapper';
		const caption = table.createCaption();
		caption.className = 'sr-only';
		let disposed = false;
		let scrollAccessQueued = false;
		const updateScrollAccess = () => {
			if (disposed || container.closest('[hidden]')) {
				return;
			}
			const overflowing = wrapper.scrollWidth > wrapper.clientWidth + 1;
			if (overflowing) {
				wrapper.tabIndex = 0;
				wrapper.setAttribute('role', 'region');
				wrapper.setAttribute('aria-label', translate(captionKey));
				wrapper.setAttribute('aria-description', translate('tableScrollHelp'));
			} else {
				for (const attribute of ['tabindex', 'role', 'aria-label', 'aria-description']) {
					wrapper.removeAttribute(attribute);
				}
			}
		};
		// Coalesce layout-reading overflow checks across synchronous multi-table/locale updates.
		const scheduleScrollAccess = () => {
			if (disposed || container.closest('[hidden]')) {
				return;
			}
			if (wrapper.getAttribute('role') === 'region') {
				wrapper.setAttribute('aria-label', translate(captionKey));
				wrapper.setAttribute('aria-description', translate('tableScrollHelp'));
			}
			if (scrollAccessQueued) {
				return;
			}
			scrollAccessQueued = true;
			queueMicrotask(() => {
				scrollAccessQueued = false;
				updateScrollAccess();
			});
		};
		wrapper.addEventListener('keydown', event => {
			if (
				disposed ||
				event.target !== wrapper ||
				event.altKey ||
				event.ctrlKey ||
				event.metaKey ||
				event.shiftKey ||
				wrapper.scrollWidth <= wrapper.clientWidth + 1 ||
				(event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
			) {
				return;
			}
			// Keep focused regions scrollable even when platform default key handling does nothing.
			event.preventDefault();
			wrapper.scrollLeft += event.key === 'ArrowLeft' ? -40 : 40;
		});
		const scrollObserver = new ResizeObserver(updateScrollAccess);
		let scrollFrame: number | undefined;
		container.dispose = () => {
			disposed = true;
			cachedRows.clear();
			scrollObserver.disconnect();
			if (scrollFrame !== undefined) {
				cancelAnimationFrame(scrollFrame);
				scrollFrame = undefined;
			}
			localeTables.delete(container);
			responsiveTables.delete(container);
		};
		let sorting = defaultSort;
		let invertSort = false;
		let sortedLength = -1;
		let rows: number;
		const headerKeys = Object.keys(headers);
		const nameColumn = headerKeys.findIndex(header => labelFromHeader(header) === 'Name');
		const iconColumns: number[] = [];
		const numericColumns: number[] = [];
		const manualHiddenColumns = new Set<number>();
		const toggleButtons: { button: HTMLButtonElement; index: number; label: string }[] = [];
		let autoMode = true;
		let autoHiddenColumns = new Set<number>();

		headerKeys.forEach((header, index) => {
			const label = labelFromHeader(header);
			if (!label || label === 'Mode') {
				iconColumns.push(index);
			}
			if (isNumericHeader(label)) {
				numericColumns.push(index);
			}
		});

		const setAutoHiddenColumns = (labels: string[]) => {
			autoHiddenColumns = new Set(
				headerKeys
					.map((header, index): [string, number] => [labelFromHeader(header), index])
					.filter(([label]) => labels?.includes(label))
					.map(([, index]) => index),
			);
		};
		setAutoHiddenColumns(columnConfig?.autoHide || []);

		const effectiveHiddenColumns = () => {
			if (!autoMode) {
				return manualHiddenColumns;
			}
			return window.innerWidth <= 900 ? autoHiddenColumns : new Set<number>();
		};

		let hasHiddenColumns = false;
		const applyRowVisibility = (row: HTMLTableRowElement, hidden: Set<number>) => {
			if (
				row.classList.contains('table-empty-row') ||
				row.classList.contains('table-group-pager')
			) {
				(row.firstElementChild as HTMLTableCellElement).colSpan = Math.max(
					1,
					headerKeys.length - hidden.size,
				);
				return;
			}
			const rowCells = row.children;
			for (let index = 0; index < rowCells.length; index++) {
				rowCells[index].classList.toggle('col-hidden', hidden.has(index));
			}
		};
		const applyColumnVisibility = () => {
			const hidden = effectiveHiddenColumns();
			const focusedCell = table.contains(document.activeElement)
				? document.activeElement?.closest<HTMLTableCellElement>('th, td')
				: null;
			if (hidden.size > 0 || hasHiddenColumns) {
				applyRowVisibility(headerRow, hidden);
				const bodyRows = body.rows;
				for (let i = 0; i < bodyRows.length; i++) {
					applyRowVisibility(bodyRows[i], hidden);
				}
				hasHiddenColumns = hidden.size > 0;
			} else if (rows === 0 || groupRows) {
				const bodyRows = body.rows;
				for (let i = 0; i < bodyRows.length; i++) {
					const row = bodyRows[i];
					if (
						row.classList.contains('table-empty-row') ||
						row.classList.contains('table-group-pager')
					) {
						(row.firstElementChild as HTMLTableCellElement).colSpan = headerKeys.length;
					}
				}
			}
			if (
				focusedCell &&
				!focusedCell.closest('.table-group-pager') &&
				hidden.has(focusedCell.cellIndex)
			) {
				const target =
					toggleButtons.find(({ index }) => index === focusedCell.cellIndex)?.button ??
					table.querySelector<HTMLButtonElement>('th:not(.col-hidden) button.table-sort');
				target?.focus();
			}
			scheduleScrollAccess();
		};

		const selectSort = (sortKey: TableSortKey<T>) => {
			if (disposed) {
				return;
			}
			invertSort = sorting === sortKey ? !invertSort : false;
			sorting = sortKey;
			sortedLength = -1;
			expandedGroups.clear();
			combinationPages.clear();
			renderTable();
		};

		// Keep header controls mounted so sorting and locale changes preserve focus.
		const head = table.createTHead();
		const headerRow = head.insertRow();
		const body = table.createTBody();
		if (linkCallback) {
			table.className = 'links';
			body.addEventListener('click', event => {
				if (disposed) {
					return;
				}
				const target = event.target instanceof Element ? event.target : null;
				const button = target?.closest<HTMLButtonElement>('button.link[data-link]');
				if (button && body.contains(button)) {
					linkCallback(button.dataset.link!, button);
				}
			});
		}
		const rowItems = new WeakMap<HTMLTableRowElement, T>();
		const rowGroups = new WeakMap<HTMLTableRowElement, T>();
		// Cache rendered rows across filter-only updates on flat tables to avoid rebuilding cells.
		const cachedRows = new Map<T, HTMLTableRowElement>();
		const headerCells = headerKeys.map(header => {
			const th = document.createElement('th');
			th.scope = 'col';
			const label = labelFromHeader(header);
			if (isNumericHeader(label)) {
				th.classList.add('numeric-cell');
			}
			if (!label || label === 'Mode') {
				th.classList.add('icon-cell');
			}
			const sortKey = headers[header];
			let control: HTMLElement = th;
			if (!label) {
				control = document.createElement('span');
				control.className = 'sr-only';
				th.appendChild(control);
			}
			if (sortKey) {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'table-sort';
				th.appendChild(button);
				control = button;
				th.dataset.sort = sortKey;
				button.addEventListener('click', () => selectSort(sortKey));
			}
			headerRow.appendChild(th);
			return { header, label, sortKey, th, control };
		});

		const paginationStatus = document.createElement('span');
		paginationStatus.className = 'sr-only';
		paginationStatus.setAttribute('role', 'status');
		const groupPagers = groupRows
			? [0, 1].map(position => {
					const pager = createTablePagination(translate, page => {
						const action = (document.activeElement as HTMLElement | null)?.dataset
							.tableAction;
						groupPage = page;
						renderTable(false, false);
						if (position === 1) {
							const top = groupPagers[0].element;
							const control = Array.from(
								top.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
									'button, input',
								),
							).find(control => control.dataset.tableAction === action);
							const target =
								control instanceof HTMLButtonElement && control.disabled
									? top.querySelector('input')
									: control;
							target?.focus({ preventScroll: true });
							top.scrollIntoView({ block: 'start' });
						}
						paginationStatus.textContent =
							pager.element.querySelector('.table-page-range')!.textContent;
					});
					const settings = document.createElement('div');
					settings.className = 'table-page-settings';
					const groupSize = createPageSizeControl(
						translate,
						'paginationGroupsPerPage',
						'group-page-size',
						size => {
							groupPage = Math.floor((groupPage * groupPageSize) / size);
							groupPageSize = size;
							renderTable(false, false);
							paginationStatus.textContent =
								pager.element.querySelector('.table-page-range')!.textContent;
						},
					);
					const combinationSize = createPageSizeControl(
						translate,
						'paginationCombinationsPerPage',
						'combination-page-size',
						size => {
							for (const [item, page] of combinationPages) {
								combinationPages.set(
									item,
									Math.floor((page * combinationPageSize) / size),
								);
							}
							combinationPageSize = size;
							renderTable(false, false);
							paginationStatus.textContent = translate(
								'paginationCombinationSizeChanged',
								{ size },
							);
						},
					);
					settings.append(groupSize.element, combinationSize.element);
					const refreshButton = document.createElement('button');
					refreshButton.type = 'button';
					refreshButton.dataset.tableAction = 'refresh';
					refreshButton.addEventListener('click', () => {
						container.refresh();
						refreshControl?.onRefresh?.();
					});
					if (refreshControl) {
						settings.appendChild(refreshButton);
					}
					pager.element.appendChild(settings);
					pager.element.classList.add('table-group-pagination');
					return { ...pager, groupSize, combinationSize, refreshButton };
				})
			: [];

		const renderTable = (
			scrollHighlight = false,
			refreshSnapshot = true,
			preservePage = false,
			reuseRows = false,
			resort = refreshSnapshot,
		) => {
			if (disposed) {
				return;
			}
			if (!reuseRows) {
				cachedRows.clear();
			}
			if (scrollFrame !== undefined) {
				cancelAnimationFrame(scrollFrame);
				scrollFrame = undefined;
			}
			const focusedControl =
				(document.activeElement instanceof HTMLAnchorElement ||
					document.activeElement instanceof HTMLButtonElement ||
					document.activeElement instanceof HTMLInputElement) &&
				body.contains(document.activeElement)
					? document.activeElement
					: undefined;
			const focusedLink = focusedControl?.dataset.link;
			const focusedAction = focusedControl?.dataset.tableAction;
			const focusedRow = focusedControl?.closest('tr');
			const groupAction =
				focusedAction === 'expand-group' || focusedAction?.startsWith('page-');
			const originalItem = focusedRow
				? (groupAction ? rowGroups : rowItems).get(focusedRow)
				: undefined;
			let aliases = new Map<T, T>();
			caption.textContent = translate(captionKey);
			if (refreshSnapshot) {
				if (resort || sortedLength !== dataset.length) {
					sortTableRows(dataset, sorting, {
						summaryRows,
						invert: invertSort,
						numericValue,
					});
					sortedLength = dataset.length;
				}
				if (groupRows) {
					const previous = groupedSnapshot;
					// Keep an untouched first page at the beginning of the final ranking.
					// Follow a browsing anchor only after paging ahead or opening a run.
					const firstVisible =
						groupPage > 0
							? previous[groupPage * groupPageSize]?.item
							: previous
									.slice(0, groupPageSize)
									.find(group => expandedGroups.has(group.item))?.item;
					const tracked: T[] = [];
					if (preservePage && firstVisible) {
						tracked.push(firstVisible);
					}
					if (groupAction && originalItem) {
						tracked.push(originalItem);
					}
					groupedSnapshot = groupConsecutiveRows(dataset, groupRows.key, filterCallback);
					aliases = reconcileGroupViews(
						previous,
						groupedSnapshot,
						expandedGroups,
						combinationPages,
						combinationPageSize,
						tracked.length > 0 ? tracked : undefined,
					);
					matchingRows = groupedSnapshot.reduce(
						(sum, group) => sum + group.items.length,
						0,
					);
					if (!preservePage) {
						groupPage = 0;
					} else if (firstVisible) {
						const anchor = aliases.get(firstVisible) ?? firstVisible;
						const index = groupedSnapshot.findIndex(group => group.item === anchor);
						if (index >= 0) {
							groupPage = Math.floor(index / groupPageSize);
						}
					}
				}
			}
			for (const { header, label, sortKey, th, control } of headerCells) {
				const translatedLabel = translateTableLabel(label || 'Image');
				if (control.textContent !== translatedLabel) {
					control.textContent = translatedLabel;
				}
				if (sortKey) {
					control.setAttribute('aria-label', translatedLabel);
				}
				if (header.includes(':')) {
					th.title = translateTableHint(header.split(':')[1]);
					control.setAttribute('aria-description', th.title);
				}
				const selected = sortKey === sorting;
				const ascending = sorting === 'name' ? !invertSort : invertSort;
				th.classList.toggle('sort-asc', selected && ascending);
				th.classList.toggle('sort-desc', selected && !ascending);
				if (selected) {
					th.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
				} else {
					th.removeAttribute('aria-sort');
				}
			}
			const focusedItem =
				originalItem && groupAction
					? (aliases.get(originalItem) ?? originalItem)
					: originalItem;
			const focusedIndex =
				focusedRow && focusedControl
					? Array.from(
							focusedRow.querySelectorAll<
								HTMLButtonElement | HTMLInputElement | HTMLAnchorElement
							>('button, input, a'),
						)
							.filter(
								button =>
									button.dataset.link === focusedLink &&
									button.dataset.tableAction === focusedAction,
							)
							.indexOf(focusedControl)
					: -1;
			const restoredRows: HTMLTableRowElement[] = [];
			const content = document.createDocumentFragment();
			const highlightedRows: HTMLTableRowElement[] = [];
			rows = 0;
			const appendRow = (item: T, groupItem?: T) => {
				let row = reuseRows && !groupRows ? cachedRows.get(item) : undefined;
				if (!row) {
					row = rowGenerator(item);
					row.children[nameColumn]?.classList.add('name-cell');
					rowItems.set(row, item);
					for (let i = 0; i < iconColumns.length; i++) {
						row.children[iconColumns[i]]?.classList.add('icon-cell');
					}
					for (let i = 0; i < numericColumns.length; i++) {
						row.children[numericColumns[i]]?.classList.add('numeric-cell');
					}
					if (!groupRows) {
						cachedRows.set(item, row);
					}
				}
				if (groupItem) {
					rowGroups.set(row, groupItem);
				}
				if (focusedItem && (groupAction ? groupItem : item) === focusedItem) {
					restoredRows.push(row);
				}
				const highlighted = Boolean(highlightCallback?.(item, dataset));
				row.classList.toggle('highlighted', highlighted);
				if (highlighted) {
					highlightedRows.push(row);
				}
				content.appendChild(row);
				rows++;
				return row;
			};
			const previousConvert = convertFragmentLinks;
			convertFragmentLinks = Boolean(linkCallback);
			try {
				const groupRange = pageRange(groupedSnapshot.length, groupPage, groupPageSize);
				groupPage = groupRange.page;
				if (groupRows) {
					for (let index = groupRange.start; index < groupRange.end; index++) {
						const group = groupedSnapshot[index];
						const expanded = expandedGroups.has(group.item);
						const range = pageRange(
							group.items.length,
							combinationPages.get(group.item) ?? 0,
							combinationPageSize,
						);
						if (expanded || range.page > 0) {
							combinationPages.set(group.item, range.page);
						} else {
							combinationPages.delete(group.item);
						}
						const items = expanded
							? group.items.slice(range.start, range.end)
							: [group.item];
						const first = appendRow(items[0], group.item);
						first.classList.add('analysis-combination-row');
						first.id = `${tableId}-group-${index}-row-${expanded ? range.start : 0}`;
						const nameCell = first.children[nameColumn];
						if (group.items.length < 2 || !nameCell) {
							continue;
						}
						first.classList.add('table-group-start');
						const pagerRow = document.createElement('tr');
						pagerRow.className = 'table-group-pager';
						pagerRow.id = `${tableId}-group-${index}-pager`;
						pagerRow.hidden = !expanded;
						rowGroups.set(pagerRow, group.item);
						if (groupAction && group.item === focusedItem) {
							restoredRows.push(pagerRow);
						}
						const pager = createTablePagination(translate, page => {
							combinationPages.set(group.item, page);
							renderTable(false, false);
							const updated = pageRange(
								group.items.length,
								page,
								combinationPageSize,
							);
							paginationStatus.textContent = translate('paginationCombinationRange', {
								first: updated.start + 1,
								last: updated.end,
								total: group.items.length,
							});
						});
						pager.element.classList.add('table-combination-pagination');
						pager.update(
							range.page,
							range.pages,
							translate('paginationCombinations', {
								name: itemName(group.item) || group.key,
							}),
							translate('paginationCombinationRange', {
								first: range.start + 1,
								last: range.end,
								total: group.items.length,
							}),
						);
						pagerRow.insertCell().appendChild(pager.element);
						content.appendChild(pagerRow);
						const renderedGroupRows = [first, pagerRow];
						const detailIds: string[] = [];
						for (let offset = 1; offset < items.length; offset++) {
							const row = appendRow(items[offset]);
							row.id = `${tableId}-group-${index}-row-${range.start + offset}`;
							row.classList.add('analysis-combination-row', 'table-group-detail');
							detailIds.push(row.id);
							renderedGroupRows.push(row);
						}
						if (expanded) {
							for (const row of renderedGroupRows) {
								row.classList.add('table-group-expanded');
							}
							renderedGroupRows.at(-1)!.classList.add('table-group-end');
						}
						const toggle = document.createElement('button');
						toggle.type = 'button';
						toggle.className = 'table-group-toggle';
						toggle.dataset.tableAction = 'expand-group';
						toggle.dataset.count = String(group.items.length);
						toggle.setAttribute('aria-controls', [...detailIds, pagerRow.id].join(' '));
						toggle.setAttribute('aria-expanded', String(expanded));
						toggle.setAttribute(
							'aria-label',
							groupRows.toggleLabel(group.item, group.items.length, expanded),
						);
						if (groupRows.description) {
							toggle.setAttribute('aria-description', groupRows.description());
						}
						toggle.append(...nameCell.childNodes);
						nameCell.appendChild(toggle);
						toggle.addEventListener('click', () => {
							if (expandedGroups.has(group.item)) {
								expandedGroups.delete(group.item);
							} else {
								expandedGroups.add(group.item);
							}
							renderTable(false, false);
						});
					}
					const rangeText = translate('paginationGroupRange', {
						first: groupedSnapshot.length ? groupRange.start + 1 : 0,
						last: groupRange.end,
						total: groupedSnapshot.length,
					});
					for (const pager of groupPagers) {
						const focusedRefresh = document.activeElement === pager.refreshButton;
						const focusedForm = pager.element.contains(document.activeElement)
							? document.activeElement?.closest('form')
							: null;
						pager.groupSize.update(groupPageSize);
						pager.combinationSize.update(combinationPageSize);
						pager.refreshButton.textContent = translate('analysisRefresh');
						pager.refreshButton.title = translate('analysisRefreshHelp');
						pager.refreshButton.hidden = !refreshControl?.available();
						if (pager.refreshButton.hidden && focusedRefresh) {
							pager.groupSize.select.focus({ preventScroll: true });
						}
						pager.update(
							groupRange.page,
							groupRange.pages,
							translate('paginationGroups'),
							rangeText,
						);
						if (focusedForm?.hidden) {
							pager.groupSize.select.focus({ preventScroll: true });
						}
					}
				} else {
					matchingRows = 0;
					for (let i = 0; i < dataset.length; i++) {
						const item = dataset[i];
						if (maxRows && rows >= maxRows && !onRender) {
							break;
						}
						if (filterCallback && !filterCallback(item)) {
							continue;
						}
						matchingRows++;
						if (!maxRows || rows < maxRows) {
							appendRow(item);
						}
					}
				}
				if (!rows) {
					const row = document.createElement('tr');
					row.className = 'table-empty-row';
					const message = row.insertCell();
					message.textContent = emptyMessage();
					content.appendChild(row);
				}

				body.replaceChildren(content);
				onRender?.({
					shown: rows,
					total: matchingRows,
					...(groupRows
						? {
								groups: {
									first: groupedSnapshot.length ? groupRange.start + 1 : 0,
									last: groupRange.end,
									total: groupedSnapshot.length,
								},
							}
						: {}),
				});
			} finally {
				convertFragmentLinks = previousConvert;
			}
			applyColumnVisibility();
			if (focusedLink !== undefined || focusedAction !== undefined) {
				const restored = restoredRows
					.flatMap(row =>
						Array.from(
							row.querySelectorAll<
								HTMLButtonElement | HTMLInputElement | HTMLAnchorElement
							>('button, input, a'),
						),
					)
					.filter(
						control =>
							control.dataset.link === focusedLink &&
							control.dataset.tableAction === focusedAction,
					)[focusedIndex];
				if (
					!refreshSnapshot &&
					restored instanceof HTMLInputElement &&
					focusedControl instanceof HTMLInputElement
				) {
					restored.value = focusedControl.value;
				}
				const target =
					restored instanceof HTMLButtonElement && restored.disabled
						? restored.closest('form')?.querySelector('input')
						: restored;
				const fallback =
					groupPagers[0]?.groupSize.select ??
					head.querySelector<HTMLButtonElement>('button');
				const visibleTarget = target?.closest('form')?.hidden
					? restoredRows[0]?.querySelector<HTMLButtonElement>('.table-group-toggle')
					: target;
				(visibleTarget ?? fallback)?.focus({ preventScroll: true });
			}

			const firstHighlight = highlightedRows[0];
			const lastHighlight = highlightedRows.at(-1);
			if (scrollHighlight) {
				if (
					firstHighlight &&
					firstHighlight.getBoundingClientRect().bottom > window.innerHeight
				) {
					firstHighlight.scrollIntoView(true);
				} else if (lastHighlight && lastHighlight.getBoundingClientRect().top < 0) {
					lastHighlight.scrollIntoView(false);
				}
			}
		};

		renderTable();

		const update = (
			scrollHighlight = false,
			refreshSnapshot = true,
			preservePage = false,
			reuseRows = false,
			resort = refreshSnapshot,
		) => {
			if (disposed) {
				return;
			}
			if (scrollFrame !== undefined) {
				cancelAnimationFrame(scrollFrame);
				scrollFrame = undefined;
			}
			// A table in a closed tab has no reading position to keep.
			const keepScroll = !scrollHighlight && !container.closest('[hidden]');
			const scrollX = keepScroll ? window.scrollX : 0;
			let scrollY = keepScroll ? window.scrollY : 0;
			const focusedOffset =
				preservePage && body.contains(document.activeElement)
					? document.activeElement!.getBoundingClientRect().top
					: undefined;
			renderTable(scrollHighlight, refreshSnapshot, preservePage, reuseRows, resort);
			if (focusedOffset !== undefined) {
				const focused = document.activeElement;
				if (focused && body.contains(focused)) {
					// Keep a focused result at its reading position as preceding runs grow.
					scrollY += focused.getBoundingClientRect().top - focusedOffset;
				} else {
					focused?.scrollIntoView({ block: 'nearest' });
					scrollY = window.scrollY;
				}
			}
			if (keepScroll) {
				scrollFrame = requestAnimationFrame(() => {
					scrollFrame = undefined;
					window.scrollTo(scrollX, scrollY);
				});
			}
		};
		container.refresh = () => update(false, true, true);
		const setMaxRows = (max: number) => {
			maxRows = max;
			update();
		};
		wrapper.appendChild(table);
		scrollObserver.observe(wrapper);
		scrollObserver.observe(table);
		const appendGroupPagers = () => {
			if (!groupRows) {
				return;
			}
			container.insertBefore(groupPagers[0].element, wrapper);
			container.append(groupPagers[1].element, paginationStatus);
		};

		if (!columnConfig?.toggleable) {
			if (groupRows) {
				container.appendChild(wrapper);
			}
			appendGroupPagers();
			container.update = update;
			container.updateFilter = () => update(false, Boolean(groupRows), false, true, false);
			container.updateLocale = () => update(false, false);
			container.setMaxRows = setMaxRows;
			localeTables.add(container);
			return container;
		}

		const toggleBar = document.createElement('div');
		toggleBar.className = 'column-toggle-bar';
		toggleBar.setAttribute('role', 'group');
		const label = document.createElement('span');
		label.className = 'col-toggle-label';
		toggleBar.appendChild(label);
		const autoButton = document.createElement('button');
		autoButton.type = 'button';
		toggleBar.appendChild(autoButton);

		const updateToggleButtons = () => {
			autoButton.className = autoMode ? 'active' : '';
			autoButton.setAttribute('aria-pressed', String(autoMode));
			const hidden = effectiveHiddenColumns();
			for (const { button, index } of toggleButtons) {
				button.className = hidden.has(index) ? '' : 'active';
				button.setAttribute('aria-pressed', String(!hidden.has(index)));
			}
		};
		const updateLabels = () => {
			label.textContent = translate('columns');
			toggleBar.setAttribute(
				'aria-label',
				`${translate('columns')}: ${translate(captionKey)}`,
			);
			autoButton.textContent = translate('autoColumns');
			autoButton.title = translate('autoColumnsTitle');
			for (const { button, label } of toggleButtons) {
				button.textContent = translateTableLabel(label);
			}
		};
		autoButton.addEventListener('click', () => {
			autoMode = !autoMode;
			applyColumnVisibility();
			updateToggleButtons();
		});

		headerKeys.forEach((header, index) => {
			const label = labelFromHeader(header);
			if (!label || (columnConfig.columns && !columnConfig.columns.includes(label))) {
				return;
			}
			const button = document.createElement('button');
			button.type = 'button';
			button.addEventListener('click', () => {
				if (autoMode) {
					// Begin manual control from the layout the user is currently seeing.
					const currentHidden = effectiveHiddenColumns();
					manualHiddenColumns.clear();
					for (const column of currentHidden) {
						manualHiddenColumns.add(column);
					}
					autoMode = false;
				}
				manualHiddenColumns.has(index)
					? manualHiddenColumns.delete(index)
					: manualHiddenColumns.add(index);
				applyColumnVisibility();
				updateToggleButtons();
			});
			toggleBar.appendChild(button);
			toggleButtons.push({ button, index, label });
		});
		updateLabels();
		updateToggleButtons();

		container.appendChild(toggleBar);
		container.appendChild(wrapper);
		appendGroupPagers();
		container.update = scrollHighlight => update(scrollHighlight);
		container.updateFilter = () => update(false, Boolean(groupRows), false, true, false);
		container.updateLocale = () => {
			update(false, false);
			updateLabels();
		};
		container.setMaxRows = setMaxRows;
		container.updateResponsive = () => {
			if (autoMode) {
				applyColumnVisibility();
				updateToggleButtons();
			}
		};
		container.updateAutoHide = labels => {
			setAutoHiddenColumns(labels || []);
			applyColumnVisibility();
			updateToggleButtons();
		};
		localeTables.add(container);
		responsiveTables.add(container);
		return container;
	};

	return { cells, fandomHref, makeSortableTable };
};
