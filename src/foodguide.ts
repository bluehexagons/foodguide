import type {
	Food,
	Recipe,
	GuideItem,
	CalculatorRow,
	AnalysisRow,
	AnalysisProgress,
	RecipeData,
	FoodCollection,
	RecipeCollection,
	Stat,
	Linkable,
} from './models.js';
import type { SortableTable } from './sortable-table.js';
import type { StringKey } from './strings.js';
import type { DropdownItem } from './dropdown.js';
import { createSavedStateStore, restoreGameSelection, type SavedState } from './preferences.js';
import { createTabStorage } from './tab-storage.js';
import { createPersonalDataUI } from './personal-data-ui.js';
import {
	applyGuideRoute,
	formatGuideRoute,
	guideTab,
	parseGuideRoute,
	type GuideTab,
} from './navigation.js';
import { createFoodSelectionResolver, getSavedFood } from './food-selection.js';
import { createAnalysisInspector, type GuideConsole } from './console-api.js';
import {
	createAnalysisFilters,
	FILTER_M0,
	FILTER_M1,
	FILTER_M2,
	FILTER_M3,
	FILTER_RECIPE,
	type FilterTaggedRow,
} from './analysis-filters.js';
import { formatSignedValue, formatStatGain, percentageGain } from './number-format.js';
import { getCollectionItem } from './collection.js';
import { bindActivation } from './activation.js';
import { adjustedStat, cookedStatChange } from './food-stats.js';

declare global {
	interface Window {
		foodGuide: GuideConsole;
		food: FoodCollection;
		recipes: RecipeCollection;
		recipeCrunchData: RecipeData;
		analysis: { made: AnalysisRow[] };
		matchingNames: ReturnType<typeof createRecipeCalculator>['matchingNames'];
	}
}
const requireElement = (id: string): HTMLElement => {
	const element = document.getElementById(id);
	if (!element) {
		throw new Error(`Missing guide element: ${id}`);
	}
	return element;
};
const eventControl = (event: Event): HTMLElement => {
	if (!(event.currentTarget instanceof HTMLElement)) {
		throw new Error('Expected an element event listener');
	}
	return event.currentTarget;
};

/*
 * Don't Starve Food Guide — main browser entry point.
 *
 * Wires up tabs, ingredient pickers, recipe tables, the statistics
 * analyzer, and mode/character/theme selectors. Pure data and helper
 * modules live in separate files (see html/foodguide-data.js for the
 * library entry point); this file is the DOM glue.
 *
 * Licensed under the Apache License, Version 2.0. See LICENSE.
 */

import {
	base_cook_time,
	characters,
	defaultStatMultipliers,
	dlcOptions,
	gameVersions,
	headings,
	modes,
	perish_fridge_mult,
	perish_ground_mult,
	perish_summer_mult,
	perish_winter_mult,
	sanity_small,
	spoiled_food_hunger,
	stale_food_health,
	stale_food_hunger,
	TOGETHER,
	WARLY,
	total_day_time,
} from './constants.js';
import { food } from './food.js';
import { createDropdownFactory } from './dropdown.js';
import { createFilterControls } from './filter-controls.js';
import {
	createRecipeCalculator,
	matchesNameFragment,
	normalizeName,
	winningRecipes,
} from './recipe-calculator.js';
import { previewCookbookDish } from './cookbook-preview.js';
import { createRecipeAnalyzer } from './recipe-analyzer.js';
import { sortIngredients } from './ingredient-sort.js';
import { groupIngredients } from './ingredient-groups.js';
import { filterCookingIngredients } from './ingredient-cooking.js';
import { createThemeController } from './theme-controller.js';
import { createIcon, initializeInformationPages } from './ui-icons.js';
import { createSortableTableFactory } from './sortable-table.js';
import { recipes, updateFoodRecipes, updateRecipeText } from './recipes.js';
import { makeImage, makeElement, makeLinkable } from './utils.js';
import {
	matchesMode,
	getActiveMultipliers,
	calculateModeMask,
	calculateCharMask,
	isCharacterApplicable,
	getCharacterFoodModifiers,
	getCharacterAbilities,
} from './mode-utils.js';
import {
	t,
	itemName,
	localizedName,
	applyTranslations,
	formatDuration,
	durationUnit,
	initLocale,
	setLocale,
	getLocale,
	listLocales,
	localeName,
	strings,
	tagLabel,
} from './strings.js';
import './locales/index.js';

(() => {
	const tabStorage = createTabStorage(
		() => window.sessionStorage,
		() => window.localStorage,
	);
	const createDropdown = createDropdownFactory({
		documentRef: document,
		translate: t,
		getStorage: () => tabStorage,
	});

	const allFoods = Array.from(food);
	const allRecipes = Array.from(recipes);
	let disjunctionLocale = '';
	let disjunctionFormatter: Intl.ListFormat | undefined;
	const formatDisjunction = (items: string[]) => {
		const locale = getLocale();
		if (disjunctionLocale !== locale) {
			disjunctionLocale = locale;
			try {
				disjunctionFormatter = new Intl.ListFormat(locale, { type: 'disjunction' });
			} catch {
				disjunctionFormatter = new Intl.ListFormat('en', { type: 'disjunction' });
			}
		}
		return disjunctionFormatter!.format(items);
	};
	const modeRefreshers: (() => void)[] = [];
	const localeTables = new Set<SortableTable>();
	/** Tables in closed tabs, which catch up with a language change when their tab opens. */
	const staleTables = new Set<SortableTable>();
	/** Deferred panel callbacks (mode/locale refreshes for closed tabs). */
	const stalePanelRefreshers = new Map<HTMLElement, Set<() => void>>();
	const deferPanelRefresh = (panel: HTMLElement, callback: () => void) => {
		let actions = stalePanelRefreshers.get(panel);
		if (!actions) {
			actions = new Set();
			stalePanelRefreshers.set(panel, actions);
		}
		actions.add(callback);
	};
	const updateTableLocales = () => {
		staleTables.clear();
		for (const table of Array.from(localeTables)) {
			if (!table.isConnected) {
				table.dispose();
			} else if (table.closest('[role=tabpanel][hidden]')) {
				staleTables.add(table);
			} else {
				table.updateLocale();
			}
		}
	};
	const updateStaleTables = (panel: HTMLElement) => {
		const actions = stalePanelRefreshers.get(panel);
		if (actions) {
			stalePanelRefreshers.delete(panel);
			for (const run of actions) {
				run();
			}
		}
		for (const table of Array.from(staleTables)) {
			if (panel.contains(table)) {
				staleTables.delete(table);
				table.updateLocale();
			}
		}
	};
	const responsiveTables = new Set<SortableTable>();
	let tableResizeTimeout: ReturnType<typeof setTimeout> | undefined;

	window.addEventListener('resize', () => {
		clearTimeout(tableResizeTimeout);
		tableResizeTimeout = setTimeout(() => {
			for (const tableContainer of Array.from(responsiveTables)) {
				if (!tableContainer.isConnected) {
					tableContainer.dispose();
				} else {
					tableContainer.updateResponsive?.();
				}
			}
		}, 150);
	});
	let simulatorLocaleRefresh: (() => void) | null = null;

	// Mode state: game version + DLC toggles + optional character
	const preferences = createSavedStateStore({
		getStorage: () => tabStorage,
		onError: error => console.warn('Unable to access saved preferences', error),
	});
	const stateWriters: ((state: SavedState) => void)[] = [];
	let initialized = false;
	let applyingRoute = false;
	let writeNavigation = () => {};
	let pushNavigation = (_tab: GuideTab) => {};
	const pickerRestorers: ((ids: (string | null)[]) => void)[] = [];
	let personalUI: ReturnType<typeof createPersonalDataUI> | undefined = undefined;
	let readInventory = (): string[] => [];
	// Capture all controllers together, including selections pruned by a game change.
	const saveState = () => {
		if (initialized && !applyingRoute) {
			personalUI?.saveInventory(readInventory());
			personalUI?.updatePot();
			preferences.update(state => {
				for (const write of stateWriters) {
					write(state);
				}
			});
			writeNavigation();
		}
	};
	const savedState = preferences.load();
	const initialRoute = parseGuideRoute(window.location.hash);
	if (initialRoute) {
		applyGuideRoute(savedState, { ...initialRoute, inventory: undefined });
	}
	let activeTabId = guideTab(savedState.activeTab);
	const selection = restoreGameSelection(savedState);
	let currentVersion = selection.version;
	const activeDlc = selection.dlc;
	let currentCharacter = selection.character;
	let modeMask = calculateModeMask(
		currentVersion,
		activeDlc,
		currentCharacter,
		gameVersions,
		dlcOptions,
		characters,
	);
	let charMask = calculateCharMask(currentCharacter, currentVersion, activeDlc, characters);
	const modeMultipliers = () =>
		getActiveMultipliers(
			currentVersion,
			activeDlc,
			currentCharacter,
			characters,
			defaultStatMultipliers,
		);
	let statMultipliers = modeMultipliers();
	let characterFoodModifiers = getCharacterFoodModifiers(currentCharacter, characters);
	stateWriters.push(state => {
		state.version = currentVersion;
		state.dlc = { giants: !!activeDlc.giants, shipwrecked: !!activeDlc.shipwrecked };
		state.character = currentCharacter;
		// Keep modeMask for backward compatibility during migration.
		state.modeMask = modeMask;
	});
	const resolveIngredient = createFoodSelectionResolver(food);

	const themeController = createThemeController({
		getStorage: () => window.localStorage,
		mediaQuery: window.matchMedia('(prefers-color-scheme: dark)'),
		rootElement: document.documentElement,
		toggleButton: document.getElementById('theme-toggle'),
		translate: t,
	});
	initializeInformationPages();

	// Initialise the i18n layer: pick a locale (storage > navigator > en),
	// populate the language picker, and apply translations to the static HTML.
	initLocale();
	window.addEventListener('storage', event => {
		if (event.storageArea !== window.localStorage) {
			return;
		}
		if (event.key === 'foodGuideTheme' || event.key === null) {
			themeController.refresh();
		}
		if (event.key === 'foodGuideLocale' || event.key === null) {
			const locale = event.newValue ?? 'en';
			if (locale !== getLocale()) {
				setLocale(locale, false);
			}
		}
	});
	// Most foods and recipes never appear in a table, so build their details and links lazily.
	let foodLinks = new Map<string, Linkable>();
	const linkFoodText = (text: string) => {
		let linked = foodLinks.get(text);
		if (linked === undefined) {
			linked = makeLinkable(text, { button: true });
			foodLinks.set(text, linked);
		}
		return linked;
	};
	let foodRecipesDirty: 'mode' | 'locale' | null = 'mode';
	const markFoodRecipesDirty = (kind: 'mode' | 'locale') => {
		foodLinks = new Map();
		if (kind === 'mode' || foodRecipesDirty === null) {
			foodRecipesDirty = kind;
		}
	};
	const ensureFoodRecipes = () => {
		if (!foodRecipesDirty) {
			return;
		}
		const matchRecipes = foodRecipesDirty === 'mode';
		foodRecipesDirty = null;
		updateFoodRecipes(
			matchRecipes
				? recipes.filter(r => matchesMode(r.modeMask, modeMask, r.charMask, charMask))
				: recipes,
			{ link: false, matchRecipes },
		);
	};
	if (getLocale() !== 'en') {
		updateRecipeText({ link: false });
	}

	const langPicker = document.querySelector<HTMLSelectElement>('#language-picker');
	if (langPicker) {
		const localeFlags: Record<string, string> = {
			en: '🇺🇸',
			es: '🇪🇸',
			zh: '🇨🇳',
			ru: '🇷🇺',
			'pt-BR': '🇧🇷',
		};
		const codes = listLocales();
		langPicker.replaceChildren();
		for (const code of codes) {
			const opt = document.createElement('option');
			opt.value = code;
			const flag = localeFlags[code];
			opt.textContent = flag ? `${flag} ${localeName(code)}` : localeName(code);
			langPicker.appendChild(opt);
		}
		langPicker.value = getLocale();
		langPicker.addEventListener('change', () => {
			setLocale(langPicker.value);
		});
	}

	const populateGameInfoNumbers = () => {
		const set = (id: string, text: string) => {
			const el = document.getElementById(id);
			if (!el) {
				return;
			}
			el.textContent = text;
		};
		const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
		set('stalehealth', pct(stale_food_health));
		set('stalehunger', pct(stale_food_hunger));
		set('spoiledhunger', pct(spoiled_food_hunger));
		set('spoiledsanity', String(sanity_small));
		set('perishground', pct(perish_ground_mult));
		set('perishwinter', pct(perish_winter_mult));
		set('perishsummer', pct(perish_summer_mult));
		set('perishfridge', pct(perish_fridge_mult));
	};
	const panelTranslators = new Map<HTMLElement, () => void>();
	const translateVisible = () => {
		const skipLink = document.querySelector<HTMLElement>('.skip-link');
		if (skipLink) {
			applyTranslations(skipLink);
		}
		const noscript = document.querySelector<HTMLElement>('noscript');
		if (noscript) {
			applyTranslations(noscript);
		}
		applyTranslations(requireElement('site-header'));
		applyTranslations(requireElement('footer'));
		const main = requireElement('main');
		for (const panel of Array.from(main.children)) {
			if (!(panel instanceof HTMLElement)) {
				continue;
			}
			let run = panelTranslators.get(panel);
			if (!run) {
				run = () => {
					applyTranslations(panel);
					if (panel.id === 'gameinfo') {
						populateGameInfoNumbers();
					}
				};
				panelTranslators.set(panel, run);
			}
			if (panel.id !== activeTabId) {
				deferPanelRefresh(panel, run);
			} else {
				run();
			}
		}
	};

	translateVisible();
	themeController.updateLabel();

	// Re-apply translations whenever the locale changes so static strings
	// (and any newly-injected DOM that uses data-i18n) update in place.
	document.addEventListener('foodguide:localechange', () => {
		translateVisible();
		themeController.updateLabel();
		if (langPicker) {
			langPicker.value = getLocale();
		}
		updateRecipeText({ link: false });
		// Rebuild per-food info lazily when a food table renders.
		markFoodRecipesDirty('locale');
		if (simulatorLocaleRefresh) {
			const simPanel = document.getElementById('simulator');
			if (simPanel?.hidden) {
				deferPanelRefresh(simPanel, simulatorLocaleRefresh);
			} else {
				simulatorLocaleRefresh();
			}
		}
		updateTableLocales();
	});

	/**
	 * Determines if the Mode column should be shown in tables.
	 * In DST mode, the Mode column is hidden unless Warly is selected.
	 * In other game modes, the Mode column is always shown.
	 */
	const shouldShowModeColumn = () => {
		// Check if we're in DST mode
		const isDST = (modeMask & TOGETHER) !== 0 && currentVersion === 'together';
		// Check if Warly is selected
		const isWarlySelected = (charMask & WARLY) !== 0;

		// Show Mode column if: not in DST, OR in DST with Warly selected
		return !isDST || isWarlySelected;
	};

	/**
	 * Returns autoHide array for tables, conditionally including 'Mode' column.
	 */
	const getAutoHideColumns = (baseColumns: string[]) => {
		const columns = [...baseColumns];
		if (!shouldShowModeColumn() && !columns.includes('Mode')) {
			columns.push('Mode');
		}
		return columns;
	};

	const tableLabelKeys: Record<string, StringKey> = {
		Image: 'tableImage',
		Name: 'tableName',
		Info: 'tableInfo',
		Mode: 'tableMode',
		Health: 'tableHealth',
		'Health+': 'tableHealthGain',
		Hunger: 'tableHunger',
		'Hunger+': 'tableHungerGain',
		Sanity: 'tableSanity',
		'Sanity+': 'tableSanityGain',
		Perish: 'tablePerish',
		'Cook Time': 'tableCookTime',
		Priority: 'tablePriority',
		Notes: 'tableNotes',
		Requires: 'tableRequires',
		Ingredients: 'tableIngredients',
	};

	const tableHintKeys: Record<string, StringKey> = {
		'Health restored (change if cooked)': 'tableHealthHint',
		'Health gained compared to ingredients': 'tableHealthGainHint',
		'Hunger restored (change if cooked)': 'tableHungerHint',
		'Hunger gained compared to ingredients': 'tableHungerGainHint',
		'Sanity restored (change if cooked)': 'tableSanityHint',
		'Sanity gained compared to ingredients': 'tableSanityGainHint',
		'Time to turn to rot (change if cooked)': 'tablePerishHint',
		'One of the highest priority recipes for a combination will be made': 'tablePriorityHint',
		'Dim, struck items cannot be used': 'tableRequiresHint',
		'Dim+struck items cannot be used': 'tableRequiresHint',
		'DLC or Game Mode required': 'tableModeHint',
	};

	const summaryLabelKeys: Record<string, StringKey> = {
		Total: 'simulatorSummaryTotal',
		Potential: 'simulatorSummaryPotential',
	};

	const translateTableLabel = (label: string) => {
		const key = tableLabelKeys[label];
		return key ? t(key) : label;
	};

	const translateSummaryLabel = (label: string) => {
		const key = summaryLabelKeys[label];
		return key ? t(key) : label;
	};

	const translateTableHint = (hint: string) => {
		const key = tableHintKeys[hint];
		return key ? t(key) : hint;
	};

	const setModeButtonSelected = (button: HTMLElement, selected: boolean) => {
		button.classList.toggle('selected', selected);
		button.setAttribute('aria-pressed', String(selected));
	};

	/**
	 * Sets game mode and updates UI accordingly.
	 * Called when the user selects a version, toggles DLC, or toggles a character.
	 */
	const setMode = () => {
		modeMask = calculateModeMask(
			currentVersion,
			activeDlc,
			currentCharacter,
			gameVersions,
			dlcOptions,
			characters,
		);
		charMask = calculateCharMask(currentCharacter, currentVersion, activeDlc, characters);
		statMultipliers = modeMultipliers();
		characterFoodModifiers = getCharacterFoodModifiers(currentCharacter, characters);

		markFoodRecipesDirty('mode');

		if (document.getElementById('statistics')?.hasChildNodes()) {
			statisticsGrinder?.dispose();
			statisticsGrinder = makeRecipeGrinder(null, true);
			requireElement('statistics').replaceChildren(statisticsGrinder.element);
		}

		updateModeControls();

		for (let i = 0; i < modeRefreshers.length; i++) {
			modeRefreshers[i]();
		}
		personalUI?.refreshInventory();
		saveState();
	};

	const updateModeControls = () => {
		// Update version button states
		const versionButtons = modePanel.querySelectorAll<HTMLElement>('.version-btn');
		for (const btn of versionButtons) {
			const ver = gameVersions[btn.dataset.version || ''];
			if (!ver) {
				continue;
			}
			setModeButtonSelected(btn, btn.dataset.version === currentVersion);
		}

		// Show/hide DLC section (only visible for 'dontstarve')
		const dlcSection = modePanel.querySelector<HTMLElement>('.dlc-section');
		const dlcDivider = modePanel.querySelector<HTMLElement>('.dlc-divider');
		if (dlcSection) {
			dlcSection.classList.toggle('hidden', currentVersion !== 'dontstarve');
		}
		if (dlcDivider) {
			dlcDivider.style.display = currentVersion === 'dontstarve' ? '' : 'none';
		}

		// Update DLC toggle states
		const dlcButtons = modePanel.querySelectorAll<HTMLElement>('.dlc-btn');
		for (const btn of dlcButtons) {
			const dlcKey = btn.dataset.dlc;
			setModeButtonSelected(btn, !!activeDlc[dlcKey || '']);
		}

		// Update character button states and visibility
		const charSection = modePanel.querySelector<HTMLElement>('.char-section');
		const charDivider = modePanel.querySelector<HTMLElement>('.char-divider');
		const charButtons = modePanel.querySelectorAll<HTMLElement>('.char-btn');
		let anyCharApplicable = false;
		for (const btn of charButtons) {
			const charName = btn.dataset.character || '';
			const applicable = isCharacterApplicable(
				charName,
				currentVersion,
				activeDlc,
				characters,
			);
			if (applicable) {
				anyCharApplicable = true;
			}
			btn.classList.toggle('hidden', !applicable);
			setModeButtonSelected(btn, applicable && charName === currentCharacter);
		}
		if (charSection) {
			charSection.classList.toggle('hidden', !anyCharApplicable);
		}
		if (charDivider) {
			charDivider.style.display = anyCharApplicable ? '' : 'none';
		}
	};

	const { matchingNames, getSuggestions, getRecipes } = createRecipeCalculator({
		getModeMask: () => modeMask,
		getCharMask: () => charMask,
		getStatMultipliers: () => statMultipliers,
		getItemModifiers: () => characterFoodModifiers.modifyItem,
	});

	const foodElement = requireElement('food');
	const recipesElement = requireElement('recipes');
	const navbar = requireElement('navbar');

	const recipeAnalyzer = createRecipeAnalyzer({
		getModeMask: () => modeMask,
		getCharMask: () => charMask,
		getStatMultipliers: () => statMultipliers,
		getItemModifiers: () => characterFoodModifiers.modifyItem,
		onRecipeData: data => {
			window.recipeCrunchData = data;
		},
	});
	const getRealRecipesFromCollection = recipeAnalyzer.analyze;
	const analysisInspector = createAnalysisInspector();

	let setTab: (id: string) => void;
	let statisticsGrinder: ReturnType<typeof makeRecipeGrinder> | undefined;

	(() => {
		const navtabs = Array.from(navbar.querySelectorAll<HTMLElement>('[data-tab]'));
		const tabs: Record<string, HTMLElement> = {};
		const elements: Record<string, HTMLElement> = {};
		let activePage: HTMLElement;
		let activeTab: HTMLElement;

		const showTab = (e: Event) => {
			if (
				e instanceof MouseEvent &&
				(e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
			) {
				return;
			}
			e.preventDefault();
			setTab(e.currentTarget instanceof HTMLElement ? e.currentTarget.dataset.tab || '' : '');
		};

		setTab = tabID => {
			if (!Object.hasOwn(tabs, tabID)) {
				return;
			}
			if (initialized && !applyingRoute && tabID !== activeTabId) {
				pushNavigation(guideTab(tabID));
			}
			activeTabId = guideTab(tabID);
			// Refresh while the panel is still closed, so the browser lays it out only once.
			updateStaleTables(elements[tabID]);
			const moveFocus =
				activePage !== elements[tabID] && activePage.contains(document.activeElement);
			activeTab.className = '';
			activeTab.setAttribute('aria-selected', 'false');
			activeTab.tabIndex = -1;
			activeTab = tabs[tabID];
			activePage.hidden = true;
			activePage = elements[tabID];
			activeTab.className = 'selected';
			activeTab.setAttribute('aria-selected', 'true');
			activeTab.tabIndex = 0;
			activePage.hidden = false;

			openReferenceTab();

			// Initialize statistics tab content on first visit
			if (tabID === 'statistics' && !activePage.hasChildNodes()) {
				statisticsGrinder = makeRecipeGrinder(null, true);
				activePage.appendChild(statisticsGrinder.element);
			}
			if (moveFocus) {
				activePage.focus();
			}
			saveState();
		};

		for (let i = 0; i < navtabs.length; i++) {
			const navtab = navtabs[i];

			if (navtab.dataset.tab) {
				navtab.setAttribute('role', 'tab');
				navtab.id = `tab-${navtab.dataset.tab}`;
				navtab.setAttribute('aria-controls', navtab.dataset.tab);
				navtab.setAttribute('aria-selected', 'false');
				navtab.tabIndex = -1;
				tabs[navtab.dataset.tab] = navtab;
				elements[navtab.dataset.tab] = requireElement(navtab.dataset.tab);
				const panel = elements[navtab.dataset.tab];
				panel.hidden = true;
				panel.tabIndex = 0;
				panel.setAttribute('role', 'tabpanel');
				panel.setAttribute('aria-labelledby', navtab.id);
				navtab.addEventListener(
					'selectstart',
					e => {
						e.preventDefault();
					},
					false,
				);
				navtab.addEventListener('click', showTab, false);
				navtab.addEventListener('keydown', event => {
					if (event.altKey || event.ctrlKey || event.metaKey) {
						return;
					}
					if (event.key === ' ') {
						event.preventDefault();
						setTab(navtab.dataset.tab!);
						return;
					}
					let next;
					if (event.key === 'ArrowRight') {
						next = (i + 1) % navtabs.length;
					} else if (event.key === 'ArrowLeft') {
						next = (i + navtabs.length - 1) % navtabs.length;
					} else if (event.key === 'Home') {
						next = 0;
					} else if (event.key === 'End') {
						next = navtabs.length - 1;
					}
					if (next !== undefined) {
						event.preventDefault();
						setTab(navtabs[next].dataset.tab!);
						navtabs[next].focus();
						return;
					}
				});
			}
		}

		activeTab = tabs[activeTabId];
		activePage = elements[activeTabId];

		activeTab.className = 'selected';
		activeTab.setAttribute('aria-selected', 'true');
		activeTab.tabIndex = 0;
		activePage.hidden = false;

		stateWriters.push(state => {
			state.activeTab = activeTab.dataset.tab;
		});
	})();

	const { cells, fandomHref, makeSortableTable } = createSortableTableFactory({
		translate: t,
		translateTableLabel,
		translateTableHint,
		translateSummaryLabel,
		localeTables,
		responsiveTables,
	});

	const pct = (base: number, val: number) => {
		if (isNaN(base) || base === val) {
			return '';
		}
		let percentChange;
		if (base < val) {
			percentChange = (val - base) / Math.abs(base);
		} else if (base > val) {
			percentChange = -(base - val) / Math.abs(base);
		} else {
			percentChange = 0;
		}
		const result = ` (${formatSignedValue((percentChange * 100).toFixed(0))}%)`;
		return result.indexOf('Infinity') === -1 ? result : ` (${formatSignedValue(val - base)})`;
	};

	const formatDays = (value: number) => formatDuration('day', value);

	const formatSeconds = (value: number) => formatDuration('sec', value);

	const formatPerish = (value?: number) =>
		isNaN(Number(value)) ? t('durationNever') : formatDays(Number(value) / total_day_time);

	const formatToDays = (value: number) =>
		t('durationToDays', { count: value, unit: durationUnit('day', value) });

	const statContext = () => ({
		statMultipliers,
		modifyItem: characterFoodModifiers.modifyItem,
		modeMask,
	});

	const formatFoodStat = (item: Food, key: Stat) => {
		const value = formatSignedValue(adjustedStat(item, key, statContext()));
		const change = cookedStatChange(item, key, statContext());
		return change ? `${value || '0'} (${formatSignedValue(change)})` : value;
	};

	const makeFoodRow = (item: Food) => {
		ensureFoodRecipes();
		let perish = formatPerish(item.perish);

		if (item.cook && (item.cook.perish || 0) !== (item.perish || 0)) {
			const dayDifference = ((item.cook.perish || 0) - (item.perish || 0)) / total_day_time;
			if (isNaN(dayDifference)) {
				perish += ` (${t('durationToNever')})`;
			} else {
				perish += ` (${
					item.perish
						? formatSignedValue(dayDifference)
						: formatToDays(Number(item.cook.perish) / total_day_time)
				})`;
			}
		}

		return cells(
			'td',
			item.img ? `${item.img}:${itemName(item)}` : '',
			fandomHref(item.name, itemName(item)),
			formatFoodStat(item, 'health'),
			formatFoodStat(item, 'hunger'),
			formatFoodStat(item, 'sanity'),
			perish,
			item.info ? linkFoodText(String(item.info)) : '',
			item.mode ? linkFoodText(`[tag:${item.mode}|img/${modes[item.mode].img}]`) : '',
		);
	};

	const tableNumericValue = (item: Food | CalculatorRow, key: string) => {
		if (
			(key === 'health' || key === 'hunger' || key === 'sanity') &&
			'preparationType' in item
		) {
			const value = adjustedStat(item, key, statContext());
			// Food rows show a zero baseline when a cooked-stat change is available.
			return isNaN(value) && 'cook' in item && cookedStatChange(item, key, statContext())
				? 0
				: value;
		}
		return Number(Reflect.get(item, key));
	};

	const makeRecipeRow = (item: CalculatorRow, health = NaN, hunger = NaN, sanity = NaN) => {
		const isDish = 'preparationType' in item;
		const mult = isDish ? (statMultipliers[item.preparationType] ?? 1) : 1;
		const itemMods = isDish ? characterFoodModifiers.modifyItem(item, modeMask) : {};
		const ihealth = (itemMods.health ?? item.health ?? NaN) * mult;
		const ihunger = (itemMods.hunger ?? item.hunger ?? NaN) * mult;
		const isanity = (itemMods.sanity ?? item.sanity ?? NaN) * mult;

		const requiresCell =
			'requires' in item && item.requires
				? typeof item.requires === 'string'
					? linkFoodText(item.requires)
					: item.requires
				: '';
		const modeCell =
			'mode' in item && item.mode
				? linkFoodText(`[tag:${item.mode}|img/${modes[item.mode].img}]`)
				: '';

		return cells(
			'td',
			item.img ? `${item.img}:${itemName(item)}` : '',
			fandomHref(item.name, itemName(item)),
			formatSignedValue(ihealth) + pct(health, ihealth),
			formatSignedValue(ihunger) + pct(hunger, ihunger),
			isNaN(isanity) ? '' : formatSignedValue(isanity) + pct(sanity, isanity),
			// Ingredient totals are not dishes, so they have no freshness or cooking time.
			isDish ? formatPerish(item.perish) : '',
			isDish ? formatSeconds((item.cooktime * base_cook_time + 0.5) | 0) : '',
			item.priority || '0',
			requiresCell,
			('note' in item && item.note) || '',
			modeCell,
		);
	};

	// food list, recipe list
	let foodHighlight: string | undefined;
	let recipeHighlight: string | undefined;
	let foodHighlighted: Food[] = [];
	let recipeHighlighted: Recipe[] = [];

	const foodSearch = document.querySelector<HTMLInputElement>('#food-search')!;
	const recipeSearch = document.querySelector<HTMLInputElement>('#recipes-search')!;
	const foodMatches = requireElement('food-matches');
	const recipeMatches = requireElement('recipes-matches');

	const highlightFoods = (name: string, { toggle = false } = {}) => {
		if (toggle && foodHighlight === name) {
			foodHighlight = '';
			foodHighlighted = [];
		} else {
			foodHighlight = name;
			foodHighlighted = name ? matchingNames(food, name, true) : [];
		}
		if (
			foodSearch.value &&
			foodHighlighted.some(item => !matchesNameFragment(item, foodSearch.value))
		) {
			foodSearch.value = '';
		}
		foodTable?.update(true);
		saveState();
	};

	const highlightRecipes = (name: string) => {
		recipeHighlight = name;
		recipeHighlighted = name ? matchingNames(recipes, name) : [];
		if (
			recipeSearch.value &&
			recipeHighlighted.some(item => !matchesNameFragment(item, recipeSearch.value))
		) {
			recipeSearch.value = '';
		}
		recipeTable?.update(true);
		saveState();
	};

	const setHighlight = (name: string, { navigateToFood = true } = {}) => {
		if (name.startsWith('recipe:') || name.startsWith('ingredient:')) {
			setTab('crockpot');
			highlightRecipes(name.startsWith('recipe:') ? `*${name.slice(7)}` : name);
		} else {
			if (navigateToFood) {
				setTab('foodlist');
			}
			// Links inside the food list toggle; links from other sections always show matches.
			highlightFoods(name, { toggle: !navigateToFood });
		}
	};

	const setFoodHighlight = (name: string) => setHighlight(name, { navigateToFood: false });

	const setRecipeHighlight = (name: string) => {
		const modeName = name.slice(name.indexOf(':') + 1);
		if (Object.hasOwn(modes, modeName)) {
			highlightRecipes(name);
		} else {
			setTab('foodlist');
			highlightFoods(name);
		}
	};

	const testFoodHighlight = (item: Food) => {
		return foodHighlighted.includes(item);
	};

	const testRecipeHighlight = (item: Recipe) => {
		return recipeHighlighted.includes(item);
	};

	const testmode = (item: GuideItem) => {
		return matchesMode(item.modeMask, modeMask, item.charMask, charMask);
	};

	const addReferencePermalink = (row: HTMLTableRowElement, item: GuideItem, tab: GuideTab) => {
		const link = document.createElement('a');
		link.className = 'reference-permalink';
		link.dataset.tableAction = 'permalink';
		link.href = formatGuideRoute({
			tab,
			selection: { version: currentVersion, dlc: activeDlc, character: currentCharacter },
			highlight: `*${item.name}`,
		});
		link.textContent = '#';
		link.setAttribute('aria-label', t('linkToItem', { name: itemName(item) }));
		link.title = t('linkToItem', { name: itemName(item) });
		const nameCell = row.children[1];
		const name = document.createElement('span');
		name.className = 'reference-name';
		name.append(...nameCell.childNodes, link);
		nameCell.appendChild(name);
		return row;
	};

	let foodTable: SortableTable | undefined;
	let recipeTable: SortableTable | undefined;

	const createFoodTable = () =>
		makeSortableTable({
			captionKey: 'tabFoodList',
			headers: {
				'': '',
				Name: 'name',
				Health: 'health',
				Hunger: 'hunger',
				Sanity: 'sanity',
				Perish: 'perish',
				Info: '',
				Mode: 'modeMask',
			},
			dataset: Array.from(food),
			numericValue: tableNumericValue,
			rowGenerator: item => addReferencePermalink(makeFoodRow(item), item, 'foodlist'),
			defaultSort: 'name',
			linkCallback: setFoodHighlight,
			highlightCallback: testFoodHighlight,
			filterCallback: item => testmode(item) && matchesNameFragment(item, foodSearch.value),
			onRender: ({ total }) => {
				foodMatches.textContent = foodSearch.value.trim()
					? t('referenceMatchCount', { count: total })
					: '';
			},
			columnConfig: {
				toggleable: true,
				columns: ['Health', 'Hunger', 'Sanity', 'Perish', 'Info', 'Mode'],
				autoHide: getAutoHideColumns(['Sanity']),
			},
		});

	const createRecipeTable = () =>
		makeSortableTable({
			captionKey: 'tabRecipeList',
			headers: {
				'': '',
				Name: 'name',
				Health: 'health',
				Hunger: 'hunger',
				Sanity: 'sanity',
				Perish: 'perish',
				'Cook Time': 'cooktime',
				'Priority:One of the highest priority recipes for a combination will be made':
					'priority',
				'Requires:Dim+struck items cannot be used': '',
				Notes: '',
				Mode: 'modeMask',
			},
			dataset: Array.from(recipes),
			numericValue: tableNumericValue,
			rowGenerator: item => addReferencePermalink(makeRecipeRow(item), item, 'crockpot'),
			defaultSort: 'name',
			linkCallback: setRecipeHighlight,
			highlightCallback: testRecipeHighlight,
			filterCallback: item => testmode(item) && matchesNameFragment(item, recipeSearch.value),
			onRender: ({ total }) => {
				recipeMatches.textContent = recipeSearch.value.trim()
					? t('referenceMatchCount', { count: total })
					: '';
			},
			columnConfig: {
				toggleable: true,
				columns: [
					'Health',
					'Hunger',
					'Sanity',
					'Perish',
					'Cook Time',
					'Priority',
					'Notes',
					'Mode',
				],
				autoHide: getAutoHideColumns(['Sanity', 'Cook Time', 'Notes']),
			},
		});

	const openReferenceTab = () => {
		if (activeTabId === 'foodlist' && !foodTable) {
			foodTable = createFoodTable();
			foodElement.appendChild(foodTable);
		}
		if (activeTabId === 'crockpot' && !recipeTable) {
			recipeTable = createRecipeTable();
			recipesElement.appendChild(recipeTable);
		}
	};
	for (const [input, getTable] of [
		[foodSearch, () => foodTable],
		[recipeSearch, () => recipeTable],
	] as const) {
		input.addEventListener('input', () => getTable()?.updateFilter());
		input.addEventListener('keydown', event => {
			if (event.key === 'Escape' && !event.isComposing && input.value) {
				event.preventDefault();
				input.value = '';
				getTable()?.updateFilter();
			}
		});
	}

	const refreshFoodListForMode = () => {
		foodHighlighted = foodHighlight ? matchingNames(food, foodHighlight, true) : [];
		foodTable?.updateAutoHide?.(getAutoHideColumns(['Sanity']));
		foodTable?.update();
	};
	const refreshRecipeListForMode = () => {
		recipeHighlighted = recipeHighlight ? matchingNames(recipes, recipeHighlight) : [];
		recipeTable?.updateAutoHide?.(getAutoHideColumns(['Sanity', 'Cook Time', 'Notes']));
		recipeTable?.update();
	};
	modeRefreshers.push(() => {
		const foodPanel = document.getElementById('foodlist');
		if (foodTable) {
			if (foodPanel?.hidden) {
				deferPanelRefresh(foodPanel, refreshFoodListForMode);
			} else {
				refreshFoodListForMode();
			}
		}
		const recipePanel = document.getElementById('crockpot');
		if (recipeTable) {
			if (recipePanel?.hidden) {
				deferPanelRefresh(recipePanel, refreshRecipeListForMode);
			} else {
				refreshRecipeListForMode();
			}
		}
	});

	// statistics analyzer
	let loadSimulatorIngredients: (items: Food[]) => void;

	const makeRecipeGrinder = (ingredients: Food[] | null, excludeDefault = false) => {
		const makableButton = document.createElement('button');
		const workspace = document.createElement('div');
		workspace.className = 'analyzer-workspace';
		const introduction = document.createElement('div');
		introduction.className = 'instructions analysis-introduction';
		const heading = makeElement('h2', t('statisticsHeading'));
		heading.setAttribute('data-i18n', 'statisticsHeading');
		const intro = makeElement('p', t('statisticsIntro'));
		intro.setAttribute('data-i18n', 'statisticsIntro');
		const costHelp = makeElement('p', t('statisticsCostHelp'));
		costHelp.className = 'section-note';
		costHelp.setAttribute('data-i18n', 'statisticsCostHelp');
		if (excludeDefault) {
			introduction.append(heading, intro, costHelp);
			workspace.append(introduction);
		}
		workspace.append(makableButton);
		let isCalculating = false;
		let clearResults = () => {};

		const updateMakableButtonLabel = () => {
			const key = isCalculating ? 'calculating' : 'calculateRecipes';
			makableButton.setAttribute('data-i18n', key);
			makableButton.textContent = t(key);
		};
		updateMakableButtonLabel();
		makableButton.className = 'makablebutton';
		const initializeGrinder = () =>
			(() => {
				clearResults();
				const availableIngredients = (ingredients ?? Array.from(food)).filter(testmode);
				const recipeMultiplier = statMultipliers.recipe;
				const modifyRecipe = characterFoodModifiers.modifyItem;
				const analysisMode = modeMask;
				const idealIngredients: Food[] = [];
				const idealSet = new Set<Food>();
				const makableRecipes: string[] = [];
				const seenRecipes = new Set<string>();
				const recipeStats = new Map<
					Recipe,
					{ health: number; hunger: number; sanity: number; index: number }
				>();
				const recipeControls = new Map<string, HTMLButtonElement>();
				const ingredientControls = new Map<string, HTMLButtonElement>();
				const tryPush = (ingredient: Food) => {
					if (!ingredient.uncookable && !ingredient.skip && !idealSet.has(ingredient)) {
						idealSet.add(ingredient);
						idealIngredients.push(ingredient);
					}
				};

				for (let i = availableIngredients.length - 1; i >= 0; i--) {
					const ingredient = availableIngredients[i];
					const cook = ingredient.cook,
						dry = ingredient.dry,
						raw = ingredient.raw,
						wet = ingredient.wet;
					if (!ingredient.skip) {
						if (!ingredient.cooked || ingredient.ideal) {
							tryPush(ingredient);
						}
					} else {
						if (cook && !cook.uncookable && !cook.skip) {
							tryPush(cook);
						} else if (dry && !dry.uncookable && !dry.skip) {
							tryPush(dry);
						}
					}

					if (ingredient.cooked && raw) {
						tryPush(raw);
					}

					if (ingredient.rackdried && wet) {
						tryPush(wet);
					}
				}

				const modeRecipes = Array.from(recipes).filter(testmode);
				const recipeIndexByObj = new Map<Recipe, number>();
				for (let i = 0; i < modeRecipes.length; i++) {
					recipeIndexByObj.set(modeRecipes[i], i);
				}
				const useBitmasks = idealIngredients.length <= 120;
				const foodIndexByObj = new Map<Food, number>();
				const foodBitM0 = new Int32Array(idealIngredients.length);
				const foodBitM1 = new Int32Array(idealIngredients.length);
				const foodBitM2 = new Int32Array(idealIngredients.length);
				const foodBitM3 = new Int32Array(idealIngredients.length);
				for (let i = 0; i < idealIngredients.length; i++) {
					foodIndexByObj.set(idealIngredients[i], i);
					if (i < 30) {
						foodBitM0[i] = 1 << i;
					} else if (i < 60) {
						foodBitM1[i] = 1 << (i - 30);
					} else if (i < 90) {
						foodBitM2[i] = 1 << (i - 60);
					} else if (i < 120) {
						foodBitM3[i] = 1 << (i - 90);
					}
				}
				let lastF1: Food | undefined;
				let lastF2: Food | undefined;
				let lastF3: Food | undefined;
				let lastF0: Food | undefined;
				let lastF0Idx = 0;
				let cursor0 = 0;
				let tripleM0 = 0;
				let tripleM1 = 0;
				let tripleM2 = 0;
				let tripleM3 = 0;

				const filters = createAnalysisFilters({
					excludedIngredients: excludeDefault
						? availableIngredients
								.filter(item => item.defaultExclude)
								.map(item => item.key)
						: [],
					excludedRecipes: excludeDefault
						? recipes.filter(item => item.defaultExclude).map(item => item.id)
						: [],
					ingredientKeys: useBitmasks
						? idealIngredients.map(item => item.key)
						: undefined,
					recipeIds: useBitmasks ? modeRecipes.map(item => item.id) : undefined,
				});
				const made: AnalysisRow[] = [];

				const deleteButton = document.createElement('button');
				deleteButton.appendChild(document.createTextNode(t('clearResults')));
				deleteButton.className = 'deleteButton';
				deleteButton.addEventListener('click', () => clearResults());

				const updateRecipeFilters = () => {
					for (const [id, button] of recipeControls) {
						recipeFilterControls.update(button, filters.recipeState(id));
					}
					makableTable.updateFilter();
				};

				const inspection = analysisInspector.register(
					ingredients ? 'discovery' : 'statistics',
					{
						selection: restoreGameSelection(captureState()),
						modeMask: analysisMode,
						charMask,
						multipliers: { ...statMultipliers },
						ingredients: idealIngredients.map(item => item.key),
					},
					made,
					filters.matches,
				);
				let paused = false;
				const resultCount = document.createElement('p');
				resultCount.className = 'analysis-result-count';
				const progressContainer = document.createElement('div');
				progressContainer.className = 'analysis-progress';
				const progressBar = document.createElement('progress');
				const progressText = document.createElement('span');
				let progress: AnalysisProgress = { checked: 0, total: 0 };
				const updateProgress = () => {
					const percent = progress.total
						? Math.floor((progress.checked / progress.total) * 100)
						: 100;
					progressBar.max = progress.total || 1;
					progressBar.value = progress.total ? progress.checked : 1;
					progressBar.setAttribute('aria-label', t('analysisProgressLabel'));
					progressText.textContent = t('analysisProgressCount', {
						checked: progress.checked.toLocaleString(getLocale()),
						total: progress.total.toLocaleString(getLocale()),
						percent,
					});
					progressBar.setAttribute('aria-valuetext', progressText.textContent);
				};
				progressContainer.append(progressBar, progressText);
				const snapshotNotice = document.createElement('p');
				snapshotNotice.className = 'analysis-snapshot-notice';
				snapshotNotice.textContent = t('analysisSnapshotNotice');
				const resetFiltersButton = document.createElement('button');
				resetFiltersButton.type = 'button';
				resetFiltersButton.className = 'resetAnalysisFiltersButton';
				resetFiltersButton.textContent = t('analysisResetFilters');
				resetFiltersButton.title = t('analysisResetFiltersHelp');
				resetFiltersButton.addEventListener('click', () => {
					filters.reset();
					recipeFilterControls.clearSearch();
					ingredientFilterControls.clearSearch();
					for (const [id, button] of ingredientControls) {
						ingredientFilterControls.update(button, filters.ingredientState(id));
					}
					updateRecipeFilters();
					analysisStatus.textContent = `${t('analysisFiltersReset')} ${resultCount.textContent}`;
				});

				const makableTable = makeSortableTable({
					captionKey: 'tableEfficientRecipes',
					refreshControl: {
						available: () => isCalculating,
						onRefresh: () => {
							analysisStatus.textContent = `${t('analysisRefreshed')} ${resultCount.textContent}`;
						},
					},
					onRender: ({ total, groups }) => {
						resultCount.textContent =
							total === 1
								? t('analysisSingleResult')
								: t('analysisResultCount', {
										first: groups!.first,
										last: groups!.last,
										groups: groups!.total,
										total,
									});
					},
					emptyMessage: () =>
						t(isCalculating ? 'analysisNoResultsYet' : 'analysisNoMatchingResults'),
					headers: {
						'': '',
						Name: 'name',
						[headings.health]: 'health',
						'Health+:Health gained compared to ingredients': 'healthpls',
						[headings.hunger]: 'hunger',
						'Hunger+:Hunger gained compared to ingredients': 'hungerpls',
						[headings.sanity]: 'sanity',
						'Sanity+:Sanity gained compared to ingredients': 'sanitypls',
						Ingredients: '',
					},
					dataset: made,
					rowGenerator: data => {
						const item = data.recipe;
						const combination = document.createElement('button');
						combination.type = 'button';
						combination.className = 'analysis-ingredients';
						combination.dataset.tableAction = 'simulate';
						combination.setAttribute(
							'aria-label',
							t('analysisTryCombination', {
								name: itemName(item),
								ingredients: data.ingredients
									.map(ingredient => itemName(ingredient))
									.join(', '),
							}),
						);
						for (const ingredient of data.ingredients) {
							const icon = makeImage(ingredient.img);
							icon.dataset.id = ingredient.key;
							icon.title = itemName(ingredient);
							icon.setAttribute('aria-hidden', 'true');
							combination.appendChild(icon);
						}
						if (data.multiple) {
							combination.setAttribute('aria-description', t('multipleResultsNote'));
							const marker = document.createElement('span');
							marker.textContent = '*';
							marker.title = t('multipleResultsNote');
							marker.setAttribute('aria-hidden', 'true');
							combination.appendChild(marker);
						}

						const row = cells(
							'td',
							item.img ? item.img : '',
							itemName(item),
							formatSignedValue(data.health),
							formatStatGain(data.healthpls, data.healthpct),
							formatSignedValue(data.hunger),
							formatStatGain(data.hungerpls, data.hungerpct),
							formatSignedValue(data.sanity),
							formatStatGain(data.sanitypls, data.sanitypct),
							combination,
						);
						row.dataset.recipe = item.id;
						const ingredientCell = row.cells[row.cells.length - 1];
						ingredientCell.className = 'analysis-ingredients-cell';
						ingredientCell.addEventListener('click', () =>
							loadSimulatorIngredients(data.ingredients),
						);
						return row;
					},
					defaultSort: 'hungerpls',
					filterCallback: filters.matches,
					groupRows: {
						key: data => data.recipe.id,
						toggleLabel: (data, count, expanded) =>
							t(expanded ? 'analysisHideCombinations' : 'analysisShowCombinations', {
								name: itemName(data.recipe),
								count,
							}),
						description: () => t('analysisGroupingHelp'),
					},
					columnConfig: {
						toggleable: true,
						columns: [
							'Health',
							'Health+',
							'Hunger',
							'Hunger+',
							'Sanity',
							'Sanity+',
							'Ingredients',
						],
						autoHide: ['Health+', 'Hunger+', 'Sanity', 'Sanity+'],
					},
				});
				const updateMakableControls = () => {
					deleteButton.textContent = t('clearResults');
					resetFiltersButton.textContent = t('analysisResetFilters');
					resetFiltersButton.title = t('analysisResetFiltersHelp');
					snapshotNotice.textContent = t('analysisSnapshotNotice');
					updateProgress();
					ingredientFilterControls.updateLocale();
					recipeFilterControls.updateLocale();
					pauseButton.textContent =
						calculationControl && calculationControl.isPaused()
							? t('resume')
							: t('pause');
					makableTable.updateLocale();
				};

				const makableDiv = document.createElement('div');
				makableDiv.className = 'makableContainer';

				const makableSummary = document.createElement('div');
				makableSummary.className = 'makableSummary';
				const makableSummaryText = document.createTextNode(t('computingCombinations'));
				makableSummary.appendChild(makableSummaryText);

				const makableFootnote = document.createElement('div');
				makableFootnote.className = 'makableFootnote';
				const makableFootnoteText = document.createTextNode(t('multipleResultsNote'));
				makableFootnote.appendChild(makableFootnoteText);

				const filterHelp = document.createElement('div');
				filterHelp.className = 'makableFilterHelp';
				filterHelp.id = ingredients ? 'discovery-filter-help' : 'statistics-filter-help';
				const filterHelpText = document.createTextNode(t('filterCycleHelp'));
				filterHelp.appendChild(filterHelpText);
				const groupingHelp = document.createElement('p');
				groupingHelp.className = 'makableGroupingHelp';
				groupingHelp.textContent = t('analysisGroupingHelp');
				const updateMakableTexts = () => {
					makableSummaryText.textContent = t(
						!isCalculating
							? 'foundValidRecipes'
							: calculationControl.isPaused()
								? 'foundValidRecipesPaused'
								: 'foundValidRecipesInProgress',
						{ count: made.length },
					);
					makableFootnoteText.textContent = t('multipleResultsNote');
					filterHelpText.textContent = t('filterCycleHelp');
					groupingHelp.textContent = t('analysisGroupingHelp');
				};
				document.addEventListener('foodguide:localechange', updateMakableTexts);

				makableDiv.append(makableSummary, progressContainer);
				makableDiv.appendChild(filterHelp);
				const analysisStatus = document.createElement('div');
				analysisStatus.className = 'sr-only';
				analysisStatus.setAttribute('role', 'status');
				makableDiv.appendChild(analysisStatus);

				const makableRecipe = document.createElement('div');
				makableRecipe.className = 'recipeFilter';
				const recipeFilterControls = createFilterControls(
					makableRecipe,
					filterHelp.id,
					'recipe',
				);
				makableDiv.append(
					recipeFilterControls.heading,
					recipeFilterControls.searchRow,
					makableRecipe,
				);

				const makableFilter = document.createElement('div');
				makableFilter.className = 'foodFilter';
				const ingredientFilterControls = createFilterControls(
					makableFilter,
					filterHelp.id,
					'ingredient',
				);

				idealIngredients.forEach(item => {
					const img = makeImage(item.img);
					img.dataset.id = item.key;
					const button = ingredientFilterControls.add(img, item, reverse => {
						filters.cycleIngredient(item.key, reverse);
						ingredientFilterControls.update(button, filters.ingredientState(item.key));
						makableTable.updateFilter();
						analysisStatus.textContent = `${button.getAttribute('aria-label')} ${resultCount.textContent}`;
					});
					ingredientFilterControls.update(button, filters.ingredientState(item.key));
					ingredientControls.set(item.key, button);
				});

				makableDiv.append(
					ingredientFilterControls.heading,
					ingredientFilterControls.searchRow,
					makableFilter,
				);

				makableDiv.append(snapshotNotice, resultCount, groupingHelp, makableTable);
				makableButton.after(makableDiv);
				makableDiv.appendChild(makableFootnote);

				// Create pause button upfront
				const pauseButton = document.createElement('button');
				pauseButton.appendChild(document.createTextNode(t('pause')));
				pauseButton.className = 'pauseButton';
				isCalculating = true;

				// Set button state BEFORE starting calculation
				const calculationFocused = document.activeElement === makableButton;
				updateMakableButtonLabel();
				makableButton.hidden = true;
				makableButton.disabled = true;
				makableSummary.append(pauseButton, resetFiltersButton, deleteButton);
				if (calculationFocused) {
					pauseButton.focus();
				}

				const calculationControl = getRealRecipesFromCollection(
					idealIngredients,
					data => {
						const recipe = data.recipe;
						const recipeId = recipe.id;
						// row update
						if (!seenRecipes.has(recipeId)) {
							seenRecipes.add(recipeId);
							let i = 0;

							for (i = 0; i < makableRecipes.length; i++) {
								if (recipeId < makableRecipes[i]) {
									break;
								}
							}

							makableRecipes.splice(i, 0, recipeId);

							const img = makeImage(recipes[makableRecipes[i].toLowerCase()].img);

							img.dataset.recipe = recipeId;
							const button = recipeFilterControls.add(
								img,
								recipe,
								reverse => {
									if (reverse) {
										filters.toggleRecipeExclusion(recipeId);
									} else {
										filters.cycleRecipe(recipeId);
									}
									updateRecipeFilters();
									analysisStatus.textContent = `${button.getAttribute('aria-label')} ${resultCount.textContent}`;
								},
								i,
							);
							recipeControls.set(recipeId, button);
							recipeFilterControls.update(button, filters.recipeState(recipeId));
						}

						let stats = recipeStats.get(recipe);
						if (!stats) {
							const mods = modifyRecipe(recipe, analysisMode);
							stats = {
								health: (mods.health ?? recipe.health ?? 0) * recipeMultiplier,
								hunger: (mods.hunger ?? recipe.hunger ?? 0) * recipeMultiplier,
								sanity: (mods.sanity ?? recipe.sanity ?? 0) * recipeMultiplier,
								index: recipeIndexByObj.get(recipe) ?? -1,
							};
							recipeStats.set(recipe, stats);
						}
						const { health, hunger, sanity, index: recipeIndex } = stats;
						const { health: ihealth, hunger: ihunger, sanity: isanity } = data.tags;
						if (useBitmasks && recipeIndex >= 0) {
							const ing = data.ingredients;
							const f0 = ing[0];
							const f1 = ing[1];
							const f2 = ing[2];
							const f3 = ing[3];
							if (f1 !== lastF1 || f2 !== lastF2 || f3 !== lastF3) {
								const i1 = foodIndexByObj.get(f1)!;
								const i2 = foodIndexByObj.get(f2)!;
								const i3 = foodIndexByObj.get(f3)!;
								tripleM0 = foodBitM0[i1] | foodBitM0[i2] | foodBitM0[i3];
								tripleM1 = foodBitM1[i1] | foodBitM1[i2] | foodBitM1[i3];
								tripleM2 = foodBitM2[i1] | foodBitM2[i2] | foodBitM2[i3];
								tripleM3 = foodBitM3[i1] | foodBitM3[i2] | foodBitM3[i3];
								lastF1 = f1;
								lastF2 = f2;
								lastF3 = f3;
								cursor0 = i1;
							}
							let i0: number;
							if (f0 === lastF0) {
								i0 = lastF0Idx;
							} else if (idealIngredients[cursor0] === f0) {
								i0 = cursor0++;
								lastF0 = f0;
								lastF0Idx = i0;
							} else {
								i0 = foodIndexByObj.get(f0)!;
								cursor0 = i0 + 1;
								lastF0 = f0;
								lastF0Idx = i0;
							}
							const row: AnalysisRow & FilterTaggedRow = {
								recipe,
								ingredients: ing,
								tags: data.tags,
								multiple: data.multiple,
								name: recipe.name,
								health,
								hunger,
								ihealth,
								ihunger,
								isanity,
								healthpls: health - ihealth,
								hungerpls: hunger - ihunger,
								sanitypls: sanity - isanity,
								healthpct: percentageGain(ihealth, health),
								hungerpct: percentageGain(ihunger, hunger),
								sanitypct: percentageGain(isanity, sanity),
								sanity,
								perish: recipe.perish,
								[FILTER_M0]: tripleM0 | foodBitM0[i0],
								[FILTER_M1]: tripleM1 | foodBitM1[i0],
								[FILTER_M2]: tripleM2 | foodBitM2[i0],
								[FILTER_M3]: tripleM3 | foodBitM3[i0],
								[FILTER_RECIPE]: recipeIndex,
							};
							made.push(row);
						} else {
							const row: AnalysisRow = {
								recipe,
								ingredients: data.ingredients,
								tags: data.tags,
								multiple: data.multiple,
								name: recipe.name,
								health,
								hunger,
								ihealth,
								ihunger,
								isanity,
								healthpls: health - ihealth,
								hungerpls: hunger - ihunger,
								sanitypls: sanity - isanity,
								healthpct: percentageGain(ihealth, health),
								hungerpct: percentageGain(ihunger, hunger),
								sanitypct: percentageGain(isanity, sanity),
								sanity,
								perish: recipe.perish,
							};
							made.push(row);
						}
					},
					currentProgress => {
						progress = currentProgress;
						inspection.update(progress);
						updateProgress();
						makableSummaryText.textContent = t('foundValidRecipesInProgress', {
							count: made.length,
						});
					},
					() => {
						//computation finished
						inspection.update(progress, 'complete');
						isCalculating = false;
						paused = false;
						snapshotNotice.hidden = true;

						const pauseFocused = document.activeElement === pauseButton;
						pauseButton.remove();

						window.analysis = {
							made,
						};

						makableTable.refresh();

						const summaryText = t('foundValidRecipes', { count: made.length });
						makableSummaryText.textContent = summaryText;
						analysisStatus.textContent = summaryText;

						updateMakableButtonLabel();
						makableButton.hidden = false;
						makableButton.disabled = false;
						if (pauseFocused) {
							makableButton.focus();
						}
					},
				);
				if (isCalculating) {
					makableTable.update();
				}
				document.addEventListener('foodguide:localechange', updateMakableControls);
				clearResults = () => {
					const restoreFocus = makableDiv.contains(document.activeElement);
					calculationControl.cancel();
					inspection.clear();
					makableDiv.remove();
					makableTable.dispose();
					document.removeEventListener('foodguide:localechange', updateMakableTexts);
					document.removeEventListener('foodguide:localechange', updateMakableControls);
					if (window.analysis?.made === made) {
						window.analysis = { made: [] };
					}
					isCalculating = false;
					updateMakableButtonLabel();
					makableButton.disabled = false;
					makableButton.hidden = false;
					if (restoreFocus) {
						makableButton.focus();
					}
					clearResults = () => {};
				};

				// Add pause/resume button functionality
				pauseButton.addEventListener('click', () => {
					if (calculationControl.isPaused()) {
						calculationControl.resume();
					} else {
						calculationControl.pause();
					}
					// Resuming may complete synchronously; completion owns its final UI state.
					if (!isCalculating) {
						return;
					}
					paused = calculationControl.isPaused();
					inspection.update(progress, paused ? 'paused' : 'running');
					snapshotNotice.hidden = paused;
					pauseButton.textContent = t(calculationControl.isPaused() ? 'resume' : 'pause');
					makableTable.update();
					updateMakableTexts();
					analysisStatus.textContent = `${makableSummaryText.textContent} ${resultCount.textContent}`;
				});
			})();

		makableButton.addEventListener('click', initializeGrinder, false);

		return {
			element: workspace,
			clearResults: () => clearResults(),
			dispose: () => {
				clearResults();
			},
		};
	};

	// Initialize statistics content after the grinder factory is available.
	const statisticsEl = document.getElementById('statistics');
	if (activeTabId === 'statistics' && statisticsEl && !statisticsEl.hasChildNodes()) {
		statisticsGrinder = makeRecipeGrinder(null, true);
		statisticsEl.appendChild(statisticsGrinder.element);
	}

	window.foodGuide = {
		food,
		recipes,
		matchingNames,
		getRecipes,
		getSuggestions,
		getState: () => {
			const state = captureState();
			return {
				tab: activeTabId,
				selection: restoreGameSelection(state),
				pot: state.pickers?.[0] ?? [],
				inventory: personalUI?.inventorySnapshot() ?? readInventory(),
			};
		},
		analyses: analysisInspector.summaries,
		analysisRows: analysisInspector.rows,
	};
	window.food = food;
	window.recipes = recipes;
	window.matchingNames = matchingNames;

	const setSlot = (slotElement: HTMLElement, item: GuideItem | null) => {
		if (item !== null) {
			slotElement.dataset.id = item.key;
		} else {
			if (
				slotElement.nextElementSibling &&
				getSlot(slotElement.nextElementSibling) !== null
			) {
				setSlot(slotElement, getSlot(slotElement.nextElementSibling));
				setSlot(slotElement.nextElementSibling as HTMLElement, null);

				return;
			} else {
				delete slotElement.dataset.id;
			}
		}

		if (item !== null) {
			const img = makeImage(item.img);
			img.title = itemName(item);
			img.setAttribute('aria-hidden', 'true');
			const name = document.createElement('span');
			name.className = 'ingredient-name';
			name.textContent = itemName(item);
			name.setAttribute('aria-hidden', 'true');
			slotElement.replaceChildren(img, name);
		} else {
			slotElement.replaceChildren();
		}

		slotElement.title = item ? itemName(item) : '';
		slotElement.setAttribute(
			'aria-label',
			item ? t('removeIngredient', { name: itemName(item) }) : t('addIngredient'),
		);
	};

	const getSlot = (slotElement: Element | null): GuideItem | null => {
		const id = slotElement instanceof HTMLElement ? slotElement.dataset.id : undefined;
		return id ? getCollectionItem(food, id) || getCollectionItem(recipes, id) || null : null;
	};

	(() => {
		const pickers = document.querySelectorAll<HTMLInputElement>('.ingredientpicker');
		let i = pickers.length;

		while (i--) {
			const dropdown = document.createElement('div');
			let ul: HTMLElement = document.createElement('ul');
			const picker = pickers[i];
			const index = i;
			const from: import('./models.js').Collection<GuideItem> =
				picker.dataset.type === 'recipes' ? recipes : food;
			const allowUncookable = !picker.dataset.cookable;
			let list = picker.nextElementSibling;
			while (list && !list.classList.contains('ingredientlist')) {
				list =
					list.querySelector && list.querySelector('.ingredientlist')
						? list.querySelector('.ingredientlist')
						: list.nextElementSibling;
			}
			if (!(list instanceof HTMLElement)) {
				throw new Error('Ingredient list not found for picker');
			}
			const parent = list;
			const clearIngredientsBtn = document.createElement('button');
			if (!parent.parentElement!.classList.contains('selectionpanel')) {
				const panel = document.createElement('div');
				panel.className = 'selectionpanel';
				const title = document.createElement('h2');
				title.id = `selected-ingredients-${index}`;
				parent.setAttribute('role', 'group');
				parent.setAttribute('aria-labelledby', title.id);
				title.className = 'selectionpanel-title';
				title.setAttribute(
					'data-i18n',
					picker.dataset.cookable
						? 'simulatorSelectedIngredients'
						: 'discoverySelectedIngredients',
				);
				title.textContent = t(
					picker.dataset.cookable
						? 'simulatorSelectedIngredients'
						: 'discoverySelectedIngredients',
				);
				parent.parentElement!.insertBefore(panel, parent);
				const headingRow = document.createElement('div');
				headingRow.className = 'selectionpanel-heading';
				headingRow.append(title, clearIngredientsBtn);
				panel.appendChild(headingRow);
				panel.appendChild(parent);
			} else {
				parent.before(clearIngredientsBtn);
			}
			interface PickerIngredientOption {
				element: HTMLSpanElement;
				key: string;
				name: string;
				marker: HTMLSpanElement;
				toggle: HTMLSpanElement;
				subtract: HTMLSpanElement;
				count: number;
			}
			const fixedSlots = Array.from(parent.querySelectorAll<HTMLElement>('.ingredient'));
			const slots: string[] = [];
			let pickerOptions: (
				| PickerIngredientOption
				| { element: HTMLSpanElement; selectFilter: () => void }
			)[] = [];
			const optionByElement = new WeakMap<HTMLElement, PickerIngredientOption>();
			let groupLabels: { element: HTMLSpanElement; key: StringKey; count: number }[] = [];
			const updateGroupLabels = () => {
				for (const { element, key, count } of groupLabels) {
					element.textContent = `${t(key)} (${count})`;
				}
			};

			const searchRow = document.createElement('div');
			searchRow.className = 'ingredient-search-row';

			const searchInputGroup = document.createElement('div');
			searchInputGroup.className = 'ingredient-search-input-group';
			searchRow.appendChild(searchInputGroup);

			picker.parentElement!.insertBefore(searchRow, picker);
			searchInputGroup.appendChild(picker);

			let limited: boolean;
			let ingredients: (Food | null)[] = [];
			let updateRecipes: () => void = () => {};
			const suggestions: Recipe[] = [];
			const inventoryrecipes: Recipe[] = [];
			let loaded = false;
			let selectedResult = -1;
			let selectedFilter = '';
			const results = requireElement('results');
			const discoverfood = requireElement('discoverfood');
			const discover = requireElement('discover');
			const makable = requireElement('makable');
			const clearSearchBtn = document.createElement('button');
			const pickerStatus = document.createElement('div');
			pickerStatus.className = 'sr-only';
			pickerStatus.setAttribute('role', 'status');
			pickerStatus.setAttribute('aria-atomic', 'true');
			pickerStatus.id = `ingredient-feedback-${index}`;
			const feedbackSpace = document.createElement('div');
			feedbackSpace.className = 'ingredient-feedback-space';
			const feedbackSizing = document.createElement('div');
			feedbackSizing.className = 'ingredient-feedback-sizing';
			feedbackSizing.setAttribute('aria-hidden', 'true');
			// Measure worst-case error strings in the overlay grid so wrapping never moves the slots.
			const updateFeedbackSizing = () => {
				const samples = [t('ingredientSlotEmpty')];
				const longestNames: { name: string; length: number }[] = [];
				let longestWord = '';
				let longestWordLen = 0;
				let secondLongestWord = '';
				let secondLongestWordLen = 0;
				for (let idx = 0; idx < from.length; idx++) {
					const item = from[idx];
					if (!testmode(item)) {
						continue;
					}
					const localized = itemName(item);
					const len = localized.length;
					if (
						longestNames.length < 5 ||
						len > longestNames[longestNames.length - 1].length
					) {
						longestNames.push({ name: localized, length: len });
						longestNames.sort((a, b) => b.length - a.length);
						if (longestNames.length > 5) {
							longestNames.length = 5;
						}
					}
					for (const word of localized.split(/\s+/)) {
						if (word.length > longestWordLen) {
							secondLongestWord = longestWord;
							secondLongestWordLen = longestWordLen;
							longestWord = localized;
							longestWordLen = word.length;
						} else if (
							word.length > secondLongestWordLen &&
							localized !== longestWord
						) {
							secondLongestWord = localized;
							secondLongestWordLen = word.length;
						}
					}
				}
				const candidateNames = new Set(longestNames.map(entry => entry.name));
				if (longestWord) {
					candidateNames.add(longestWord);
				}
				if (secondLongestWord) {
					candidateNames.add(secondLongestWord);
				}
				for (const candidate of candidateNames) {
					if (fixedSlots.length) {
						samples.push(t('ingredientPotFull', { name: candidate }));
					}
					samples.push(t('ingredientNotSelected', { name: candidate }));
				}
				const fragment = document.createDocumentFragment();
				for (const message of samples) {
					const sample = document.createElement('div');
					sample.className = 'ingredient-feedback';
					sample.textContent = message;
					fragment.appendChild(sample);
				}
				feedbackSizing.replaceChildren(fragment);
			};
			const pickerSummary = document.createElement('div');
			pickerSummary.className = 'ingredient-search-summary';
			pickerSummary.id = `ingredient-summary-${index}`;
			const showAllIngredients = document.createElement('button');
			showAllIngredients.type = 'button';
			showAllIngredients.className = 'ingredient-show-all';
			showAllIngredients.setAttribute('data-i18n', 'ingredientShowAll');
			showAllIngredients.textContent = t('ingredientShowAll');
			showAllIngredients.setAttribute('aria-describedby', pickerSummary.id);
			const searchResultsSummary = document.createElement('div');
			searchResultsSummary.className = 'ingredient-search-results';
			searchResultsSummary.append(pickerSummary, showAllIngredients);
			const feedbackHeader = document.createElement('div');
			feedbackHeader.className = 'ingredient-feedback-header';
			const shortcutHint = document.createElement('span');
			shortcutHint.className = 'ingredient-shortcuts';
			const shortcutKey = fixedSlots.length
				? 'ingredientShortcuts'
				: 'ingredientDiscoveryShortcuts';
			shortcutHint.setAttribute('data-i18n', shortcutKey);
			shortcutHint.textContent = t(shortcutKey);
			feedbackHeader.append(searchResultsSummary, shortcutHint);
			const pickerHelp = document.createElement('div');
			pickerHelp.className = 'sr-only';
			pickerHelp.id = `ingredient-help-${index}`;
			const helpKey = fixedSlots.length
				? 'ingredientSearchHelp'
				: 'ingredientDiscoverySearchHelp';
			pickerHelp.setAttribute('data-i18n', helpKey);
			pickerHelp.textContent = t(helpKey);
			searchRow.appendChild(pickerHelp);
			let searchAnnouncement: number | undefined;
			let cookingHiddenCount = 0;
			let pickerError:
				| {
						key: 'ingredientPotFull' | 'ingredientNotSelected' | 'ingredientSlotEmpty';
						params: { name?: string };
				  }
				| undefined;
			const isChoosingFilter = () =>
				pickerOptions.length > 0 && 'selectFilter' in pickerOptions[0];
			const updatePickerDescription = () => {
				const description = [pickerSummary.id];
				if (!isChoosingFilter()) {
					description.unshift(pickerHelp.id);
				}
				if (pickerError) {
					description.push(pickerStatus.id);
				}
				picker.setAttribute('aria-describedby', description.join(' '));
			};
			const updateSummaryVisibility = () => {
				pickerSummary.hidden = dropdown.hidden && !pickerError;
				showAllIngredients.hidden =
					dropdown.hidden || cookingHiddenCount === 0 || !picker.value.trim();
			};
			const cancelSearchAnnouncement = () => {
				window.clearTimeout(searchAnnouncement);
				searchAnnouncement = undefined;
			};
			const announcePicker = (message: string, visible = false) => {
				cancelSearchAnnouncement();
				if (!visible) {
					pickerError = undefined;
				}
				pickerStatus.classList.toggle('sr-only', !visible);
				pickerStatus.classList.toggle('ingredient-feedback', visible);
				pickerStatus.replaceChildren(document.createTextNode(message));
				updateSummaryVisibility();
				updatePickerDescription();
			};
			const updateSearchFeedback = (announce = false) => {
				cancelSearchAnnouncement();
				if (pickerStatus.classList.contains('ingredient-feedback')) {
					announcePicker('');
				}
				const count = pickerOptions.length;
				const choosingFilter = isChoosingFilter();
				shortcutHint.hidden = choosingFilter;
				updatePickerDescription();
				picker.setAttribute(
					'aria-keyshortcuts',
					choosingFilter ? 'Enter' : 'Enter Shift+Enter Control+Enter Meta+Enter',
				);
				let message = t(
					choosingFilter
						? 'ingredientFilterOptions'
						: count === 0
							? cookingHiddenCount > 0
								? 'ingredientCookingEmpty'
								: 'ingredientSearchEmpty'
							: count === 1
								? 'ingredientSearchOne'
								: 'ingredientSearchCount',
					{ count, view: t('cookingAll') },
				);
				if (count > 0 && cookingHiddenCount > 0 && picker.value.trim()) {
					message += ` ${t('ingredientCookingHidden', { count: cookingHiddenCount })}`;
				}
				pickerSummary.textContent = message;
				updateSummaryVisibility();
				if (announce && searchRow.contains(document.activeElement)) {
					searchAnnouncement = window.setTimeout(() => {
						searchAnnouncement = undefined;
						if (!dropdown.hidden && searchRow.contains(document.activeElement)) {
							announcePicker(message);
						}
					}, 300);
				}
			};
			const announceIngredient = (
				key: 'ingredientAdded' | 'ingredientRemoved',
				id?: string,
			) => {
				const item = id ? getCollectionItem(from, id) : undefined;
				if (item) {
					announcePicker(t(key, { name: itemName(item) }));
				}
			};

			const ingredientActionTimers = new WeakMap<
				HTMLElement,
				ReturnType<typeof setTimeout>
			>();
			const flashIngredientActionError = (
				target: HTMLElement | null,
				key: NonNullable<typeof pickerError>['key'],
				params: { name?: string } = {},
			) => {
				if (!target) {
					return;
				}
				pickerError = { key, params };
				announcePicker(t(key, { ...params, name: localizedName(params.name || '') }), true);

				window.clearTimeout(ingredientActionTimers.get(target));
				target.classList.remove('ingredient-action-error');
				void target.offsetWidth;
				target.classList.add('ingredient-action-error');
				ingredientActionTimers.set(
					target,
					window.setTimeout(() => {
						target.classList.remove('ingredient-action-error');
						ingredientActionTimers.delete(target);
					}, 400),
				);
			};

			const removeSlotById = (id?: string, all = false) => {
				if (!id) {
					return -1;
				}

				if (limited) {
					let removed = -1;
					// Work backwards: clearing a slot compacts the following ingredients.
					for (let i = fixedSlots.length - 1; i >= 0; i--) {
						if (getSlot(fixedSlots[i])?.key === id) {
							setSlot(fixedSlots[i], null);
							removed = i;
							if (!all) {
								break;
							}
						}
					}
					if (removed !== -1 && loaded) {
						updateRecipes();
						saveState();
					}
					return removed;
				}

				const i = slots.indexOf(id);
				if (i === -1) {
					return -1;
				}

				const existingSlot = Array.from(parent.children).find(
					child => child instanceof HTMLElement && child.dataset.id === id,
				);
				if (existingSlot) {
					parent.removeChild(existingSlot);
				}
				slots.splice(i, 1);
				ensureEmptySlot();
				if (loaded) {
					updateRecipes();
					saveState();
				}

				return i;
			};

			const pickItem = (id: string, target: HTMLElement, isRemoval = false) => {
				let result;
				const removing = isRemoval || (!limited && slots.includes(id));

				if (isRemoval) {
					result = removeSlotById(id);
				} else if (!limited && slots.indexOf(id) !== -1) {
					result = removeSlotById(id);
				} else {
					result = appendSlot(id);
				}

				if (result === -1) {
					flashIngredientActionError(
						target,
						limited && !removing ? 'ingredientPotFull' : 'ingredientNotSelected',
						{
							name: getCollectionItem(from, id)?.name || id,
						},
					);
				} else {
					announceIngredient(removing ? 'ingredientRemoved' : 'ingredientAdded', id);
				}
			};
			const removeAllCopies = (id: string, target: HTMLElement) => {
				const name = getCollectionItem(from, id)?.name || id;
				if (removeSlotById(id, true) === -1) {
					flashIngredientActionError(target, 'ingredientNotSelected', { name });
				} else {
					announcePicker(t('ingredientAllRemoved', { name: localizedName(name) }));
				}
			};

			const ensureEmptySlot = () => {
				// Only for unlimited mode (Discovery page)
				if (limited) {
					return;
				}

				// Preserve the add button so removing its neighbor does not lose focus.
				const existingEmptySlot = parent.querySelector<HTMLElement>(
					'.ingredient:not([data-id])',
				);
				if (existingEmptySlot) {
					if (existingEmptySlot !== parent.lastElementChild) {
						parent.appendChild(existingEmptySlot);
					}
					return;
				}

				// Add a single empty slot at the end
				const emptySlot = document.createElement('button');
				emptySlot.type = 'button';
				emptySlot.className = 'ingredient';
				setSlot(emptySlot, null);
				bindActivation(emptySlot, () => picker.focus(), removeSlot);
				parent.appendChild(emptySlot);
			};

			const appendSlot = (id?: string) => {
				const item = id
					? getCollectionItem(food, id) || getCollectionItem(recipes, id) || null
					: null;

				if (!id) {
					console.warn('ID not set');
					return -1;
				}
				if (!item) {
					console.warn('Item not found', id);
					return -1;
				}

				if (limited) {
					for (let i = 0; i < fixedSlots.length; i++) {
						if (getSlot(fixedSlots[i]) === null) {
							setSlot(fixedSlots[i], item);
							if (loaded) {
								updateRecipes();
								saveState();
							}

							return i;
						}
					}

					return -1;
				} else {
					if (slots.indexOf(id) === -1) {
						slots.push(id);
						const i = document.createElement('button');
						i.type = 'button';
						i.className = 'ingredient';
						setSlot(i, item);
						bindActivation(i, removeSlot, removeSlot);
						parent.appendChild(i);

						// Ensure there's always an empty "+" slot at the end
						ensureEmptySlot();

						if (loaded) {
							updateRecipes();
							saveState();
						}

						return 1;
					}

					return -1;
				}
			};

			const actionAt = (target: EventTarget | null) =>
				target instanceof Element
					? target.closest('.ingredient-subtract, .ingredient-toggle')
					: null;
			let pressedAction: Element | null | undefined;
			let releasedAction: Element | null | undefined;
			// Build one reusable option shell; pointer shortcuts live inside the atomic option
			// so keyboard users stay on the combobox without nested interactive controls.
			const optionTemplate = document.createElement('span');
			optionTemplate.className = 'item';
			optionTemplate.setAttribute('role', 'option');
			optionTemplate.setAttribute('aria-selected', 'false');
			const templateName = document.createElement('span');
			templateName.className = 'text';
			const templateActions = document.createElement('span');
			templateActions.className = 'ingredient-option-actions';
			templateActions.setAttribute('aria-hidden', 'true');
			const templateToggle = document.createElement('span');
			templateToggle.className = 'ingredient-toggle';
			const templateCheckbox = document.createElement('span');
			templateCheckbox.className = 'ingredient-toggle-visual';
			const templateMarker = document.createElement('span');
			templateMarker.className = 'ingredient-picked-marker';
			templateCheckbox.appendChild(templateMarker);
			templateToggle.appendChild(templateCheckbox);
			const templateSubtract = document.createElement('span');
			templateSubtract.className = 'ingredient-subtract';
			templateSubtract.hidden = true;
			const templateMinus = document.createElement('span');
			templateMinus.className = 'ingredient-subtract-visual';
			templateSubtract.appendChild(templateMinus);
			// Draw the minus in CSS so it doesn't alter the ingredient's name.
			templateActions.append(templateToggle, templateSubtract);
			optionTemplate.append(templateName, document.createTextNode(' '), templateActions);

			const liIntoPicker = function (this: HTMLElement, item: GuideItem) {
				const localized = itemName(item);
				const li = optionTemplate.cloneNode(true) as HTMLSpanElement;
				const name = li.firstChild as HTMLSpanElement;
				const actions = li.lastChild as HTMLSpanElement;
				const toggle = actions.firstChild as HTMLSpanElement;
				const marker = toggle.firstChild!.firstChild as HTMLSpanElement;
				const subtract = actions.lastChild as HTMLSpanElement;

				const img = makeImage(item.img);
				img.setAttribute('aria-hidden', 'true');
				img.title = localized;
				li.insertBefore(img, name);
				name.textContent = localized;

				li.dataset.id = item.key;
				li.id = `ingredient-result-${index}-${pickerOptions.length}`;
				li.setAttribute('aria-label', localized);

				const entry: PickerIngredientOption = {
					element: li,
					key: item.key,
					name: localized,
					marker,
					toggle,
					subtract,
					count: -1,
				};
				optionByElement.set(li, entry);
				this.appendChild(li);
				pickerOptions.push(entry);
			};

			const updateSelectionIndicators = () => {
				const counts = new Map<string, number>();
				if (limited) {
					for (let s = 0; s < fixedSlots.length; s++) {
						const id = fixedSlots[s].dataset.id;
						if (id) {
							counts.set(id, (counts.get(id) || 0) + 1);
						}
					}
				} else {
					for (let s = 0; s < slots.length; s++) {
						const id = slots[s];
						if (id) {
							counts.set(id, (counts.get(id) || 0) + 1);
						}
					}
				}
				for (let o = 0; o < pickerOptions.length; o++) {
					const option = pickerOptions[o];
					if (!('key' in option)) {
						continue;
					}
					const count = counts.get(option.key) || 0;
					if (option.count === count) {
						continue;
					}
					const firstInit = option.count === -1;
					option.count = count;
					const { element, name, marker, toggle, subtract } = option;
					element.classList.toggle('faded', count > 0);
					marker.textContent = count > 1 ? String(count) : '';
					toggle.title = t(count ? 'removeAllIngredient' : 'addNamedIngredient', {
						name,
					});
					subtract.hidden = count <= 1;
					if (firstInit) {
						subtract.title = t('removeOneIngredient', { name });
					}
					// The accessible name must include the quantity shown in the badge.
					element.setAttribute('aria-label', count > 1 ? `${name} ${count}` : name);
					if (count) {
						element.setAttribute(
							'aria-description',
							t(limited ? 'ingredientInPot' : 'ingredientInInventory', { count }),
						);
					} else if (!firstInit) {
						element.removeAttribute('aria-description');
					}
				}
			};

			const removeSlot = (e: Event) => {
				const target = eventControl(e);
				e.preventDefault();

				if (limited) {
					if (getSlot(target) !== null) {
						const removedId = target.dataset.id;
						setSlot(target, null);
						updateRecipes();
						saveState();
						announceIngredient('ingredientRemoved', removedId);

						return removedId;
					} else {
						// Empty slot clicked - focus the search bar
						if (e.type === 'contextmenu') {
							flashIngredientActionError(target, 'ingredientSlotEmpty');
						} else {
							picker.focus();
						}
						return null;
					}
				} else {
					const i = slots.indexOf(target.dataset.id || '');
					if (i === -1) {
						flashIngredientActionError(target, 'ingredientSlotEmpty');
						return null;
					}
					const removedId = target.dataset.id;

					slots.splice(i, 1);
					const focused = target.contains(document.activeElement);
					const nextSlot = target.nextElementSibling || target.previousElementSibling;
					parent.removeChild(target);

					// Ensure there's always an empty "+" slot at the end
					ensureEmptySlot();
					if (focused) {
						if (nextSlot instanceof HTMLElement && nextSlot.isConnected) {
							nextSlot.focus();
						} else {
							picker.focus();
						}
					}

					updateRecipes();
					saveState();
					announceIngredient('ingredientRemoved', removedId);

					return removedId;
				}
			};

			const appendFilterOptions = (list: HTMLElement, mode: string, query: string) => {
				const choices = [];
				if (mode === 'tag') {
					const fragment = normalizeName(query);
					const available = from.filter(
						item => testmode(item) && (allowUncookable || !item.uncookable),
					);
					for (const value of Object.keys(strings.tags)) {
						const label = tagLabel(value);
						if (
							(value.includes(fragment) || normalizeName(label).includes(fragment)) &&
							available.some(item => Boolean(item[value as keyof GuideItem]))
						) {
							choices.push({ value, label, image: '' });
						}
					}
					choices.sort((a, b) => a.label.localeCompare(b.label, getLocale()));
				} else if (mode === 'recipe') {
					const seen = new Set<string>();
					for (const recipe of matchingNames(recipes, query, true)) {
						if (testmode(recipe) && !recipe.trash && !seen.has(recipe.lowerName)) {
							seen.add(recipe.lowerName);
							choices.push({
								value: recipe.name,
								label: itemName(recipe),
								image: recipe.img,
							});
						}
					}
				}
				if (!choices.length) {
					return;
				}

				const options = document.createElement('div');
				options.className = 'ingredient-options';
				options.classList.toggle('tag-filter-options', mode === 'tag');
				for (const { value, label, image } of choices) {
					const element = makeElement('span', undefined, 'item');
					element.id = `ingredient-result-${index}-${pickerOptions.length}`;
					element.setAttribute('role', 'option');
					element.setAttribute('aria-label', label);
					element.setAttribute('aria-selected', 'false');
					element.title = label;
					if (image) {
						const icon = makeImage(image);
						icon.setAttribute('aria-hidden', 'true');
						element.append(icon);
					}
					element.append(
						makeElement('span', label, mode === 'tag' ? 'tag-filter-label' : 'text'),
					);
					const selectFilter = () => {
						picker.value = value;
						selectedFilter = getSearch();
						picker.focus();
						refreshPicker();
					};
					element.addEventListener('click', selectFilter);
					options.append(element);
					pickerOptions.push({ element, selectFilter });
				}
				list.append(options);
			};

			const refreshPicker = (announce = true) => {
				dropdown.hidden = false;
				picker.setAttribute('aria-expanded', 'true');
				selectedResult = -1;
				picker.removeAttribute('aria-activedescendant');
				splitTag();
				const search = getSearch();
				let names = matchingNames(from, search, allowUncookable);
				const matchingCount = names.length;
				const cookingPref = cookingControls.getValue();
				if (cookingPref !== 'all') {
					names = filterCookingIngredients(names, cookingPref, {
						ingredients: allFoods,
						recipes: allRecipes,
						modeMask,
						charMask,
					});
				}
				cookingHiddenCount = matchingCount - names.length;

				const sortType = sortControls.getValue();
				names = sortIngredients(names, sortType, {
					statMultipliers,
					modifyItem: characterFoodModifiers.modifyItem,
					modeMask,
					search,
				});

				dropdown.removeChild(ul);

				ul = document.createElement('div');
				ul.className = 'ingredient-result-groups';
				ul.classList.toggle('is-grouped', groupControls.getValue() !== 'none');
				pickerOptions = [];
				groupLabels = [];
				if (!matchingCount && search !== selectedFilter) {
					appendFilterOptions(ul, baseSearchControls.getValue(), picker.value.trim());
				}
				for (const group of groupIngredients(
					names,
					groupControls.getValue(),
					sortType === 'auto' && Boolean(picker.value.trim()),
				)) {
					const section = document.createElement('div');
					section.className = 'ingredient-result-group';
					if (group.label) {
						const heading = document.createElement('span');
						heading.className = 'ingredient-group-heading';
						heading.id = `ingredient-group-${index}-${group.key}`;
						heading.setAttribute('role', 'presentation');
						section.setAttribute('role', 'group');
						section.setAttribute('aria-labelledby', heading.id);
						section.appendChild(heading);
						groupLabels.push({
							element: heading,
							key: group.label,
							count: group.items.length,
						});
					}
					const options = document.createElement('div');
					options.className = 'ingredient-options';
					group.items.forEach(liIntoPicker, options);
					section.appendChild(options);
					ul.appendChild(section);
				}
				updateGroupLabels();
				pickerOptions.forEach(({ element }, optionIndex) => {
					element.setAttribute('aria-posinset', String(optionIndex + 1));
					element.setAttribute('aria-setsize', String(pickerOptions.length));
				});

				dropdown.appendChild(ul);
				updateSelectionIndicators();
				updateSearchFeedback(announce);
			};

			const pickerTables: SortableTable[] = [];
			const disposePickerTables = () => {
				for (const table of pickerTables) {
					table.dispose();
				}
				pickerTables.length = 0;
			};

			let disposeActiveDiscoveryGrinder = () => {};
			const pickerPanel = picker.closest<HTMLElement>('[role=tabpanel]');
			const refreshInitialPicker = () => {
				refreshPicker(false);
				updateRecipes();
			};
			if (parent.id === 'ingredients') {
				//simulator
				loadSimulatorIngredients = items => {
					for (const [slotIndex, slot] of fixedSlots.entries()) {
						setSlot(slot, items[slotIndex] ?? null);
					}
					setPickerSearch('', false);
					updateRecipes();
					setTab('simulator');
					fixedSlots[0].focus();
					announcePicker(t('analysisIngredientsLoaded', { count: items.length }));
					saveState();
				};

				const searchFor = (name: string, target: HTMLElement) => {
					const matches = matchingNames(from, name, allowUncookable);

					if (matches.length === 1) {
						const result = appendSlot(matches[0].key);
						if (result === -1) {
							flashIngredientActionError(target, 'ingredientPotFull', {
								name: matches[0].name,
							});
						} else {
							fixedSlots[result].focus();
							announceIngredient('ingredientAdded', matches[0].key);
						}
					} else {
						picker.focus();
						setPickerSearch(name);
					}
				};

				let updateSimulatorHeadings = () => {};
				updateRecipes = () => {
					disposePickerTables();
					updateSimulatorHeadings = () => {};
					ingredients = fixedSlots.map(slot => {
						const item = getSlot(slot);
						return item && 'nameObject' in item ? item : null;
					});

					results.replaceChildren();
					updateSelectionIndicators();
					if (ingredients.every(item => item === null)) {
						return;
					}

					const cooking = getRecipes(ingredients);
					const health = cooking[0].health;
					const hunger = cooking[0].hunger;
					const sanity = cooking[0].sanity;
					const winners = winningRecipes(cooking);
					const fullPot = ingredients.every(item => item !== null);

					let table = makeSortableTable({
						captionKey: 'tableCookingResults',
						headers: {
							'': '',
							Name: 'name',
							[headings.health]: 'health',
							[headings.hunger]: 'hunger',
							[headings.sanity]: 'sanity',
							[headings.perish]: 'perish',
							'Cook Time': 'cooktime',
							'Priority:One of the highest priority recipes for a combination will be made':
								'priority',
							'Requires:Dim, struck items cannot be used': '',
							Notes: '',
							'Mode:DLC or Game Mode required': 'modeMask',
						},
						dataset: cooking,
						numericValue: tableNumericValue,
						rowGenerator: item => {
							return makeRecipeRow(item, health, hunger, sanity);
						},
						defaultSort: 'priority',
						summaryRows: 2,
						linkCallback: searchFor,
						highlightCallback: item => item.priority === winners[0]?.priority,
						columnConfig: {
							toggleable: true,
							columns: [
								'Health',
								'Hunger',
								'Sanity',
								'Perish',
								'Cook Time',
								'Priority',
								'Notes',
								'Mode',
							],
							autoHide: getAutoHideColumns(['Sanity', 'Cook Time', 'Notes']),
						},
					});

					const outcomeSection = makeElement('section');
					outcomeSection.className = 'tool-section';
					const outcomeHeading = makeElement('h2');
					const outcomeNote = makeElement('p');
					outcomeNote.className = 'section-note outcome-note';
					outcomeSection.append(outcomeHeading, outcomeNote, table);
					results.append(outcomeSection);
					pickerTables.push(table);

					let suggestionHeading: HTMLHeadingElement | undefined;
					let suggestionNote: HTMLParagraphElement | undefined;
					if (ingredients[0] !== null) {
						getSuggestions(suggestions, ingredients, cooking);

						if (suggestions.length > 0) {
							const suggestionSection = makeElement('section');
							suggestionSection.className = 'tool-section';
							suggestionHeading = makeElement('h2');
							suggestionNote = makeElement('p');
							suggestionNote.className = 'section-note';
							suggestionSection.append(suggestionHeading, suggestionNote);
							table = makeSortableTable({
								captionKey: 'tableRecipeSuggestions',
								headers: {
									'': '',
									Name: 'name',
									'Health:(% more than ingredients)': 'health',
									'Hunger:(% more than ingredients)': 'hunger',
									[headings.sanity]: 'sanity',
									[headings.perish]: 'perish',
									'Cook Time': 'cooktime',
									'Priority:One of the highest priority recipes for a combination will be made':
										'priority',
									'Requires:Dim, struck items cannot be used': '',
									Notes: '',
									'Mode:DLC or Game Mode required': 'modeMask',
								},
								dataset: suggestions,
								numericValue: tableNumericValue,
								rowGenerator: item => {
									return makeRecipeRow(item, health, hunger, sanity);
								},
								defaultSort: 'priority',
								linkCallback: searchFor,
								columnConfig: {
									toggleable: true,
									columns: [
										'Health',
										'Hunger',
										'Sanity',
										'Perish',
										'Cook Time',
										'Priority',
										'Notes',
										'Mode',
									],
									autoHide: getAutoHideColumns(['Sanity', 'Cook Time', 'Notes']),
								},
							});
							suggestionSection.append(table);
							results.append(suggestionSection);
							pickerTables.push(table);
						}
					}

					// Update headings and notes in place on locale changes; updateTableLocales() refreshes the tables once.
					updateSimulatorHeadings = () => {
						outcomeHeading.textContent = t('tableCookingResults');
						outcomeNote.textContent = fullPot
							? winners.length
								? t('simulatorMakes', {
										recipes: formatDisjunction(winners.map(itemName)),
									})
								: t('cookbookUnavailable')
							: t('discoveryHighlightsNote');
						if (suggestionHeading && suggestionNote) {
							suggestionHeading.textContent = t('tableRecipeSuggestions');
							suggestionNote.textContent = t('discoveryMoreSuggestions');
						}
					};
					updateSimulatorHeadings();
				};
				simulatorLocaleRefresh = () => updateSimulatorHeadings();
			} else if (parent.id === 'inventory') {
				//discovery
				let discoveryGrinder: ReturnType<typeof makeRecipeGrinder> | undefined;
				disposeActiveDiscoveryGrinder = () => {
					discoveryGrinder?.dispose();
					discoveryGrinder = undefined;
				};
				updateRecipes = () => {
					disposePickerTables();
					disposeActiveDiscoveryGrinder();
					ingredients = Array.from(parent.querySelectorAll<HTMLElement>('.ingredient'))
						.map(slot => {
							const item = getSlot(slot);
							return item && 'nameObject' in item ? item : null;
						})
						.filter((item): item is Food => item !== null); // Filter out empty slots

					discoverfood.replaceChildren();
					discover.replaceChildren();
					makable.replaceChildren();
					const hasIngredients = ingredients.length > 0;
					requireElement('discovery-empty').hidden = hasIngredients;
					for (const container of [discoverfood, discover, makable]) {
						container.closest<HTMLElement>('.tool-section')!.hidden = !hasIngredients;
					}

					if (ingredients.length > 0) {
						const foodTable = makeSortableTable({
							captionKey: 'discoveryFoodStatsHeading',
							headers: {
								'': '',
								Name: 'name',
								[headings.health]: 'health',
								[headings.hunger]: 'hunger',
								[headings.sanity]: 'sanity',
								[headings.perish]: 'perish',
								Info: '',
								'Mode:DLC or Game Mode required': 'modeMask',
							},
							dataset: ingredients.filter((item): item is Food => item !== null),
							numericValue: tableNumericValue,
							rowGenerator: makeFoodRow,
							defaultSort: 'name',
							linkCallback: name => setHighlight(name),
							columnConfig: {
								toggleable: true,
								columns: ['Health', 'Hunger', 'Sanity', 'Perish', 'Info', 'Mode'],
								autoHide: getAutoHideColumns(['Sanity']),
							},
						});

						discoverfood.appendChild(foodTable);
						pickerTables.push(foodTable);
						getSuggestions(inventoryrecipes, ingredients, null, true);

						if (inventoryrecipes.length > 0) {
							const table = makeSortableTable({
								captionKey: 'discoveryRecipesHeading',
								headers: {
									'': '',
									Name: 'name',
									[headings.health]: 'health',
									[headings.hunger]: 'hunger',
									[headings.sanity]: 'sanity',
									[headings.perish]: 'perish',
									'Cook Time': 'cooktime',
									'Priority:One of the highest priority recipes for a combination will be made':
										'priority',
									'Requires:Dim, struck items cannot be used': '',
									Notes: '',
									'Mode:DLC or Game Mode required': 'modeMask',
								},
								dataset: inventoryrecipes,
								numericValue: tableNumericValue,
								rowGenerator: makeRecipeRow,
								defaultSort: 'name',
								linkCallback: name => setHighlight(name),
								columnConfig: {
									toggleable: true,
									columns: [
										'Health',
										'Hunger',
										'Sanity',
										'Perish',
										'Cook Time',
										'Priority',
										'Notes',
										'Mode',
									],
									autoHide: getAutoHideColumns(['Sanity', 'Cook Time', 'Notes']),
								},
							});

							discover.appendChild(table);
							pickerTables.push(table);

							discoveryGrinder = makeRecipeGrinder(
								ingredients.filter((item): item is Food => item !== null),
							);
							makable.appendChild(discoveryGrinder.element);
						} else {
							const empty = makeElement('p', t('discoveryNoRecipes'));
							empty.className = 'section-empty';
							discover.append(empty);
							makable.closest<HTMLElement>('.tool-section')!.hidden = true;
						}
					}

					updateSelectionIndicators();
				};
			}

			if (fixedSlots.length !== 0) {
				limited = true;

				fixedSlots.forEach(slot => {
					setSlot(slot, null);
					bindActivation(slot, removeSlot, removeSlot);
				});
			} else {
				limited = false;
			}

			pickerRestorers[index] = ids => {
				const requested = ids
					.map(id => (id ? resolveIngredient(id, modeMask, charMask) : undefined))
					.filter(
						(item): item is Food => !!item && (allowUncookable || !item.uncookable),
					);
				const restored = limited
					? requested.slice(0, fixedSlots.length)
					: [...new Map(requested.map(item => [item.key, item])).values()];
				const current = limited
					? fixedSlots.map(slot => getSlot(slot)?.key).filter(Boolean)
					: slots;
				if (
					loaded &&
					current.length === restored.length &&
					restored.every((item, position) => item.key === current[position])
				) {
					// Returning through history must retain a matching analysis and its pages.
					return;
				}
				const wasLoaded = loaded;
				// Restore as one edit: rebuilding analysis tables for each item is expensive.
				loaded = false;
				try {
					if (limited) {
						for (const slot of [...fixedSlots].reverse()) {
							setSlot(slot, null);
						}
					} else {
						parent.replaceChildren();
						slots.length = 0;
					}
					for (const item of restored) {
						appendSlot(item.key);
					}
				} finally {
					loaded = wasLoaded;
				}
				ensureEmptySlot();
				if (loaded) {
					disposeActiveDiscoveryGrinder();
					if (pickerPanel?.hidden) {
						deferPanelRefresh(pickerPanel, refreshInitialPicker);
					} else {
						refreshPicker(false);
						updateRecipes();
					}
				}
			};
			pickerRestorers[index](savedState.pickers?.[index] ?? []);

			loaded = true;

			// Ensure Discovery page starts with an empty "+" slot
			ensureEmptySlot();
			// Sort controls for ingredient picker
			const sortControls = createDropdown({
				items: [
					{ value: 'auto', key: 'sortAuto' },
					{ value: 'name', key: 'sortName' },
					{ value: 'health', key: 'sortHealth' },
					{ value: 'hunger', key: 'sortHunger' },
					{ value: 'sanity', key: 'sortSanity' },
					{ value: 'perish', key: 'sortPerish' },
				],
				initialValue: 'auto',
				buttonClass: 'sortingredients',
				storageKey: 'foodGuideSortPreference',
				storageIndex: index,
				onSelect: () => {
					updateSortHelp();
					refreshPicker();
				},
			});
			const sortHelp = document.createElement('span');
			sortHelp.className = 'sr-only';
			sortHelp.id = `ingredient-sort-help-${index}`;
			sortHelp.setAttribute('data-i18n', 'sortAutoHelp');
			sortHelp.textContent = t('sortAutoHelp');
			const updateSortHelp = () => {
				if (sortControls.getValue() === 'auto') {
					sortControls.button.setAttribute('aria-describedby', sortHelp.id);
					sortControls.button.title = t('sortAutoHelp');
				} else {
					sortControls.button.removeAttribute('aria-describedby');
					sortControls.button.title = '';
				}
			};
			updateSortHelp();
			const groupControls = createDropdown({
				items: [
					{ value: 'none', key: 'groupNone' },
					{ value: 'type', key: 'groupType' },
					{ value: 'preparation', key: 'groupPreparation' },
				],
				initialValue: 'none',
				buttonClass: 'groupingredients',
				storageKey: 'foodGuideGroupPreference',
				storageIndex: index,
				onSelect: () => refreshPicker(),
			});
			const cookingControls = createDropdown({
				items: [
					{ value: 'all', key: 'cookingAll' },
					{ value: 'practical', key: 'cookingPractical' },
					{ value: 'everyday', key: 'cookingEveryday' },
				],
				initialValue: 'all',
				buttonClass: 'cookingingredients',
				storageKey: 'foodGuideCookingPreference',
				storageIndex: index,
				onSelect: () => {
					updateCookingHelp();
					refreshPicker();
				},
			});
			const cookingHelp = document.createElement('span');
			cookingHelp.className = 'sr-only';
			cookingHelp.id = `ingredient-cooking-help-${index}`;
			cookingControls.button.setAttribute('aria-describedby', cookingHelp.id);
			const updateCookingHelp = () => {
				const key =
					cookingControls.getValue() === 'practical'
						? 'cookingPracticalHelp'
						: cookingControls.getValue() === 'everyday'
							? 'cookingEverydayHelp'
							: 'cookingAllHelp';
				cookingHelp.textContent = t(key);
				cookingControls.button.title = t(key);
			};
			updateCookingHelp();
			showAllIngredients.addEventListener('click', () => {
				cookingControls.setValue('all', { persist: true });
				updateCookingHelp();
				picker.focus();
				refreshPicker();
			});
			// Search controls
			const searchTypeKeys: (DropdownItem & { prefix: string; placeholderKey: StringKey })[] =
				[
					{
						value: 'name',
						key: 'searchTypeName',
						prefix: '',
						placeholderKey: 'searchPlaceholderName',
					},
					{
						value: 'tag',
						key: 'searchTypeTag',
						prefix: 'tag:',
						placeholderKey: 'searchPlaceholderTag',
					},
					{
						value: 'recipe',
						key: 'searchTypeRecipe',
						prefix: 'recipe:',
						placeholderKey: 'searchPlaceholderRecipe',
					},
				];
			const setSearchPlaceholder = (key: StringKey) => {
				picker.setAttribute('data-i18n-attr-placeholder', key);
				picker.setAttribute('data-i18n-attr-aria-label', key);
				picker.placeholder = t(key);
				picker.setAttribute('aria-label', t(key));
			};
			const baseSearchControls = createDropdown({
				labelKey: 'pickerSearchType',
				items: searchTypeKeys,
				initialValue: 'name',
				buttonClass: 'searchselector',
				onSelect: item => {
					picker.value = '';
					selectedFilter = '';
					setSearchPlaceholder(item.placeholderKey);
					refreshPicker();
				},
			});
			setSearchPlaceholder(
				(
					searchTypeKeys.find(k => k.value === baseSearchControls.getValue()) ||
					searchTypeKeys[0]
				).placeholderKey,
			);

			searchInputGroup.insertBefore(baseSearchControls.container, picker);

			const getSearch = () => (baseSearchControls.getItem()?.prefix || '') + picker.value;
			const splitTag = () => {
				const parts = picker.value.split(/: */);
				if (parts.length === 2) {
					const tag = `${parts[0].toLowerCase()}:`;
					const name = parts[1];
					const found = searchTypeKeys.find(k => k.prefix === tag);
					if (found) {
						baseSearchControls.setValue(found.value);
						setSearchPlaceholder(found.placeholderKey);
						picker.value = name;
					}
				}
			};
			const setPickerSearch = (value: string, announce = true) => {
				baseSearchControls.setValue('name');
				setSearchPlaceholder('searchPlaceholderName');
				picker.value = value;
				refreshPicker(announce);
			};
			dropdown.className = 'ingredientdropdown';
			dropdown.id = `ingredient-results-${index}`;
			showAllIngredients.setAttribute('aria-controls', dropdown.id);
			dropdown.setAttribute('role', 'listbox');
			picker.setAttribute('role', 'combobox');
			picker.setAttribute('aria-autocomplete', 'list');
			picker.setAttribute('aria-expanded', 'true');
			picker.setAttribute('aria-controls', dropdown.id);
			dropdown.appendChild(ul);
			// Keep mouse selections in the combobox without intercepting touch scrolling or focus.
			dropdown.addEventListener('pointerdown', event => {
				pressedAction = event.button === 0 ? actionAt(event.target) : undefined;
				releasedAction = undefined;
				if (event.pointerType === 'mouse') {
					event.preventDefault();
				}
			});
			dropdown.addEventListener('pointerup', event => {
				releasedAction = actionAt(event.target);
			});
			dropdown.addEventListener('pointercancel', () => {
				pressedAction = undefined;
				releasedAction = undefined;
			});
			const optionFromEvent = (target: EventTarget | null) => {
				const li =
					target instanceof Element
						? target.closest<HTMLElement>('.item[role="option"]')
						: null;
				return li ? optionByElement.get(li) : undefined;
			};
			bindActivation(
				dropdown,
				event => {
					const option = optionFromEvent(event.target);
					if (!option) {
						return;
					}
					const press = pressedAction;
					const release = releasedAction;
					pressedAction = undefined;
					releasedAction = undefined;
					// The browser can retarget a drag between badges and the tile to their
					// common ancestor, where it would otherwise be treated as an add.
					const pointerClick =
						event.detail > 0 && press !== undefined && release !== undefined;
					if (pointerClick && press !== release) {
						return;
					}
					const action = pointerClick ? release : actionAt(event.target);
					const li = option.element;
					if (action === option.subtract) {
						if (li.classList.contains('faded')) {
							pickItem(option.key, li, true);
						}
					} else if (action === option.toggle && li.classList.contains('faded')) {
						removeAllCopies(option.key, li);
					} else {
						pickItem(option.key, li);
					}
				},
				event => {
					const option = optionFromEvent(event.target);
					if (option) {
						pickItem(option.key, option.element, true);
					}
				},
			);

			if (pickerPanel?.hidden) {
				deferPanelRefresh(pickerPanel, refreshInitialPicker);
				deferPanelRefresh(pickerPanel, updateFeedbackSizing);
			} else {
				refreshPicker(false);
				updateFeedbackSizing();
			}

			clearSearchBtn.className = 'clearsearchbtn';
			clearSearchBtn.type = 'button';
			clearSearchBtn.setAttribute('data-i18n-attr-aria-label', 'clearSearch');
			clearSearchBtn.setAttribute('aria-label', t('clearSearch'));
			clearSearchBtn.setAttribute('data-i18n-attr-title', 'clearSearch');
			clearSearchBtn.title = t('clearSearch');
			clearSearchBtn.append(createIcon('close'));
			searchInputGroup.append(clearSearchBtn);

			clearSearchBtn.addEventListener('click', () => {
				picker.focus();
				setPickerSearch('');
			});

			clearIngredientsBtn.className = 'clearingredientsbtn';
			clearIngredientsBtn.type = 'button';
			const clearLabel = makeElement('span', t('clearIngredients'));
			clearLabel.dataset.i18n = 'clearIngredients';
			clearIngredientsBtn.append(createIcon('trash'), clearLabel);

			clearIngredientsBtn.addEventListener('click', () => {
				// Check if there are any ingredients to clear
				let hasIngredients = !limited && !!personalUI?.inventorySnapshot().length;
				for (let i = 0; i < parent.children.length; i++) {
					if (getSlot(parent.children[i])) {
						hasIngredients = true;
						break;
					}
				}

				if (!hasIngredients) {
					return;
				}

				// Warn user on Discovery tab (unlimited mode) before clearing
				if (!limited && !confirm(t('confirmClearInventory'))) {
					return;
				}

				// Clear all ingredients - handle limited vs unlimited mode differently
				if (limited) {
					// Limited mode: clear from last to first to avoid
					// setSlot's shift-left logic moving items around
					for (let i = fixedSlots.length - 1; i >= 0; i--) {
						if (getSlot(fixedSlots[i])) {
							setSlot(fixedSlots[i], null);
						}
					}
					updateRecipes();
				} else {
					// Unlimited mode: remove elements directly, then rebuild
					personalUI?.clearInventory();
					const children = Array.from(parent.children);
					children.forEach(child => {
						if (getSlot(child)) {
							parent.removeChild(child);
						}
					});
					slots.length = 0;
					ensureEmptySlot();
					updateRecipes();
				}
				saveState();
				announcePicker(t('ingredientsCleared'));
			});
			// Display mode controls (Icons / Names / List)
			const displayModeControls = createDropdown({
				items: [
					{ value: 'names', key: 'displayModeNames' },
					{ value: 'icons', key: 'displayModeIcons' },
					{ value: 'list', key: 'displayModeList' },
				],
				initialValue: 'names',
				buttonClass: 'displaymodeingredients',
				storageKey: 'foodGuideDisplayMode',
				storageIndex: index,
				onSelect: (_, mode) => {
					dropdown.classList.remove('hidetext', 'listmode');
					if (mode === 'icons') {
						dropdown.classList.add('hidetext');
					} else if (mode === 'list') {
						dropdown.classList.add('listmode');
					}
				},
			});
			{
				const mode = displayModeControls.getValue();
				if (mode === 'icons') {
					dropdown.classList.add('hidetext');
				} else if (mode === 'list') {
					dropdown.classList.add('listmode');
				}
			}

			// Density controls
			const densityControls = createDropdown({
				labelKey: 'pickerDensity',
				items: [
					{ value: 'cozy', key: 'densityCozy' },
					{ value: 'normal', key: 'densityNormal' },
					{ value: 'compact', key: 'densityCompact' },
				],
				initialValue: 'compact',
				buttonClass: 'displaymodeingredients densityingredients',
				storageKey: 'foodGuideDensityMode',
				storageIndex: index,
				onSelect: (_, mode) => {
					dropdown.classList.remove('density-cozy', 'density-normal', 'density-compact');
					dropdown.classList.add(`density-${mode}`);
				},
			});
			dropdown.classList.add(`density-${densityControls.getValue()}`);

			const controlsGroup = document.createElement('div');
			controlsGroup.className = 'ingredient-search-controls';

			controlsGroup.append(
				displayModeControls.container,
				densityControls.container,
				sortControls.container,
				groupControls.container,
				cookingControls.container,
				sortHelp,
				cookingHelp,
			);
			searchRow.appendChild(controlsGroup);

			searchRow.parentNode!.insertBefore(dropdown, parent.parentElement!);
			feedbackSpace.append(feedbackHeader, feedbackSizing, pickerStatus);
			searchRow.parentNode!.insertBefore(feedbackSpace, parent.parentElement!);

			picker.addEventListener('input', event => {
				selectedFilter = '';
				refreshPicker(!event.isComposing);
			});
			picker.addEventListener('compositionstart', cancelSearchAnnouncement);
			picker.addEventListener('compositionend', () => updateSearchFeedback(true));
			picker.addEventListener('keydown', event => {
				if (event.isComposing || event.altKey) {
					return;
				}
				const options = pickerOptions;
				if (event.key === 'Enter' && options.length) {
					if (dropdown.hidden) {
						return;
					}
					event.preventDefault();
					const target = options[Math.max(0, selectedResult)];
					if ('selectFilter' in target) {
						target.selectFilter();
					} else if (event.ctrlKey || event.metaKey) {
						removeAllCopies(target.key, target.element);
					} else {
						pickItem(target.key, target.element, event.shiftKey);
					}
					return;
				}
				if (event.ctrlKey || event.metaKey) {
					return;
				}
				if (event.key === 'Escape') {
					dropdown.hidden = true;
					updateSummaryVisibility();
					cancelSearchAnnouncement();
					picker.setAttribute('aria-expanded', 'false');
					selectedResult = -1;
				} else if (event.key === 'ArrowDown' && options.length) {
					dropdown.hidden = false;
					picker.setAttribute('aria-expanded', 'true');
					selectedResult = (selectedResult + 1) % options.length;
				} else if (event.key === 'ArrowUp' && options.length) {
					dropdown.hidden = false;
					picker.setAttribute('aria-expanded', 'true');
					selectedResult = selectedResult <= 0 ? options.length - 1 : selectedResult - 1;
				} else {
					return;
				}
				event.preventDefault();
				options.forEach(({ element: option }, optionIndex) => {
					const selected = optionIndex === selectedResult;
					option.classList.toggle('selected', selected);
					option.setAttribute('aria-selected', String(selected));
				});
				const activeOption = options[selectedResult];
				updateSummaryVisibility();
				if (activeOption) {
					picker.setAttribute('aria-activedescendant', activeOption.element.id);
					activeOption.element.scrollIntoView({ block: 'nearest' });
				} else {
					picker.removeAttribute('aria-activedescendant');
				}
			});

			picker.addEventListener(
				'focus',
				() => {
					dropdown.hidden = false;
					updateSummaryVisibility();
					picker.setAttribute('aria-expanded', 'true');
				},
				false,
			);

			picker.addEventListener(
				'blur',
				() => {
					cancelSearchAnnouncement();
					selectedResult = -1;
					picker.removeAttribute('aria-activedescendant');
					for (const { element } of pickerOptions) {
						element.classList.remove('selected');
						element.setAttribute('aria-selected', 'false');
					}
				},
				false,
			);

			if (!pickerPanel?.hidden) {
				updateRecipes();
			}

			stateWriters.push(state => {
				state.pickers ??= [];
				state.pickers[index] = limited
					? fixedSlots.map(slot => getSlot(slot)?.key ?? null)
					: [];
			});
			if (!limited) {
				readInventory = () => [...slots];
			}

			const refreshSelection = () => {
				if (limited) {
					// Clearing a slot shifts later ingredients left. Check those slots first.
					for (const slot of [...fixedSlots].reverse()) {
						const item = getSlot(slot);
						if (item && 'nameObject' in item) {
							setSlot(slot, resolveIngredient(item.key, modeMask, charMask) ?? null);
						}
					}
				} else {
					slots.length = 0;
					for (const slot of parent.querySelectorAll<HTMLElement>(
						'.ingredient[data-id]',
					)) {
						const item = resolveIngredient(slot.dataset.id || '', modeMask, charMask);
						if (item && !slots.includes(item.key)) {
							slots.push(item.key);
							setSlot(slot, item);
						} else {
							slot.remove();
						}
					}
					ensureEmptySlot();
				}
			};
			const refreshPickerForMode = () => {
				refreshPicker();
				updateRecipes();
				updateFeedbackSizing();
			};
			modeRefreshers.push(() => {
				refreshSelection();
				disposeActiveDiscoveryGrinder();
				if (pickerPanel?.hidden) {
					deferPanelRefresh(pickerPanel, refreshPickerForMode);
				} else {
					refreshPickerForMode();
				}
			});
			const refreshPickerForLocale = () => {
				const error = pickerError;
				const wasHidden = dropdown.hidden;
				refreshSelection();
				refreshPicker(false);
				dropdown.hidden = wasHidden;
				picker.setAttribute('aria-expanded', String(!wasHidden));
				updateSortHelp();
				updateCookingHelp();
				updateFeedbackSizing();
				if (error) {
					pickerError = error;
					announcePicker(
						t(error.key, {
							...error.params,
							name: localizedName(error.params.name || ''),
						}),
						true,
					);
				}
				for (const slot of parent.querySelectorAll<HTMLElement>('.ingredient')) {
					const item = getSlot(slot);
					if (!item) {
						slot.setAttribute('aria-label', t('addIngredient'));
					}
				}
			};
			document.addEventListener('foodguide:localechange', () => {
				if (pickerPanel?.hidden) {
					deferPanelRefresh(pickerPanel, refreshPickerForLocale);
				} else {
					refreshPickerForLocale();
				}
			});
		}
	})();

	// --- Mode selector UI ---

	const selectVersion = (versionName: string) => {
		if (!versionName || !gameVersions[versionName]) {
			return;
		}
		currentVersion = versionName;
		// Clear character if not applicable to the new version
		if (
			currentCharacter &&
			!isCharacterApplicable(currentCharacter, currentVersion, activeDlc, characters)
		) {
			currentCharacter = null;
		}
		setMode();
	};

	const toggleDlc = (dlcKey: string) => {
		if (!dlcKey || !dlcOptions[dlcKey]) {
			return;
		}
		activeDlc[dlcKey || ''] = !activeDlc[dlcKey || ''];
		// Clear character if no longer applicable
		if (
			currentCharacter &&
			!isCharacterApplicable(currentCharacter, currentVersion, activeDlc, characters)
		) {
			currentCharacter = null;
		}
		setMode();
	};

	const selectCharacter = (charName: string) => {
		if (!charName || !characters[charName]) {
			return;
		}
		if (!isCharacterApplicable(charName, currentVersion, activeDlc, characters)) {
			return;
		}
		currentCharacter = currentCharacter === charName ? null : charName;
		setMode();
	};

	// Build mode selectors into the header
	const headerTop = document.querySelector<HTMLElement>('.header-top');
	if (!headerTop) {
		throw new Error('Missing guide header');
	}
	const modePanel = headerTop; // mode buttons are injected directly into header-top

	const updateModeButtonTitles = () => {
		for (const [selector, field, definitions] of [
			['.version-btn', 'version', gameVersions],
			['.dlc-btn', 'dlc', dlcOptions],
			['.char-btn', 'character', characters],
		] as const) {
			for (const btn of modePanel.querySelectorAll<HTMLElement>(selector)) {
				const definition = definitions[btn.dataset[field] || ''];
				if (!definition) {
					continue;
				}
				const label = itemName(definition);
				btn.setAttribute('aria-label', label);
				btn.title = label;
				for (const icon of btn.querySelectorAll<HTMLElement>('.icon')) {
					icon.title = label;
				}
			}
		}
		for (const btn of modePanel.querySelectorAll<HTMLElement>('.dlc-btn')) {
			const dlcKey = btn.dataset.dlc;
			if (!dlcKey || !dlcOptions[dlcKey]) {
				continue;
			}
			btn.title = `${itemName(dlcOptions[dlcKey])}\n${t('dlcToggleHint')}`;
		}

		for (const btn of modePanel.querySelectorAll<HTMLElement>('.char-btn')) {
			const charName = btn.dataset.character || '';
			if (!charName || !characters[charName]) {
				continue;
			}
			const charAbilities = getCharacterAbilities(charName, characters);
			const abilityText = charAbilities.length > 0 ? `\n${charAbilities.join('\n')}` : '';
			btn.title = `${itemName(characters[charName])}\n${t('characterToggleHint')}${abilityText}`;
		}
	};
	document.addEventListener('foodguide:localechange', updateModeButtonTitles);

	// Section: Game version
	const versionSection = document.createElement('div');
	versionSection.className = 'mode-section';

	const versionLabel = document.createElement('span');
	versionLabel.className = 'mode-label';
	versionLabel.setAttribute('data-i18n', 'modeLabelGame');
	versionLabel.textContent = t('modeLabelGame');
	versionLabel.id = 'versionSection-label';
	versionSection.setAttribute('role', 'group');
	versionSection.setAttribute('aria-labelledby', versionLabel.id);
	versionSection.appendChild(versionLabel);

	for (const name in gameVersions) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.setAttribute('aria-label', itemName(gameVersions[name]));
		btn.className = 'mode-btn version-btn';
		btn.dataset.version = name;
		btn.addEventListener('click', () => selectVersion(name), false);
		btn.title = itemName(gameVersions[name]);

		const img = makeImage(`img/${gameVersions[name].img}`);
		img.setAttribute('aria-hidden', 'true');
		img.title = itemName(gameVersions[name]);
		img.dataset.version = name;
		btn.appendChild(img);

		versionSection.appendChild(btn);
	}

	headerTop.appendChild(versionSection);

	// Divider (DLC)
	const divider1 = document.createElement('div');
	divider1.className = 'mode-divider dlc-divider';
	headerTop.appendChild(divider1);

	// Section: DLC toggles (only for 'dontstarve')
	const dlcSection = document.createElement('div');
	dlcSection.className = 'mode-section dlc-section';

	const dlcLabel = document.createElement('span');
	dlcLabel.className = 'mode-label';
	dlcLabel.setAttribute('data-i18n', 'modeLabelDlc');
	dlcLabel.textContent = t('modeLabelDlc');
	dlcLabel.id = 'dlcSection-label';
	dlcSection.setAttribute('role', 'group');
	dlcSection.setAttribute('aria-labelledby', dlcLabel.id);
	dlcSection.appendChild(dlcLabel);

	for (const name in dlcOptions) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.setAttribute('aria-label', itemName(dlcOptions[name]));
		btn.className = 'mode-btn dlc-btn';
		btn.dataset.dlc = name;
		btn.addEventListener('click', () => toggleDlc(name), false);
		btn.title = `${itemName(dlcOptions[name])}\n${t('dlcToggleHint')}`;

		const img = makeImage(`img/${dlcOptions[name].img}`);
		img.setAttribute('aria-hidden', 'true');
		img.title = itemName(dlcOptions[name]);
		img.dataset.dlc = name;
		btn.appendChild(img);

		dlcSection.appendChild(btn);
	}

	headerTop.appendChild(dlcSection);

	// Divider (Character)
	const divider2 = document.createElement('div');
	divider2.className = 'mode-divider char-divider';
	headerTop.appendChild(divider2);

	// Section: Character selection
	const charSection = document.createElement('div');
	charSection.className = 'mode-section char-section';

	const charLabel = document.createElement('span');
	charLabel.className = 'mode-label';
	charLabel.setAttribute('data-i18n', 'modeLabelCharacter');
	charLabel.textContent = t('modeLabelCharacter');
	charLabel.id = 'charSection-label';
	charSection.setAttribute('role', 'group');
	charSection.setAttribute('aria-labelledby', charLabel.id);
	charSection.appendChild(charLabel);

	for (const name in characters) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.setAttribute('aria-label', itemName(characters[name]));
		btn.className = 'mode-btn char-btn';
		btn.dataset.character = name;
		btn.addEventListener('click', () => selectCharacter(name), false);
		const charAbilities = getCharacterAbilities(name, characters);
		const abilityText = charAbilities.length > 0 ? `\n${charAbilities.join('\n')}` : '';
		btn.title = `${itemName(characters[name])}\n${t('characterToggleHint')}${abilityText}`;

		const img = makeImage(`img/${characters[name].img}`);
		img.setAttribute('aria-hidden', 'true');
		img.dataset.character = name;
		btn.appendChild(img);

		charSection.appendChild(btn);
	}

	headerTop.appendChild(charSection);

	updateModeControls();
	openReferenceTab();
	const captureState = () => {
		const state: SavedState = {};
		for (const write of stateWriters) {
			write(state);
		}
		return state;
	};
	const routeStateFor = (tab: GuideTab, snapshot = false) => {
		const state = captureState();
		return {
			tab,
			selection: restoreGameSelection(state),
			...(snapshot && tab === 'simulator' ? { ingredients: state.pickers?.[0] ?? [] } : {}),
			...(snapshot && tab === 'discovery'
				? {
						inventory: personalUI?.inventorySnapshot() ?? readInventory(),
					}
				: {}),
			highlight:
				tab === 'foodlist'
					? foodHighlight
					: tab === 'crockpot'
						? recipeHighlight
						: undefined,
		};
	};
	const routeFor = (tab: GuideTab, snapshot = false) =>
		formatGuideRoute(routeStateFor(tab, snapshot));
	let lastRouteHash = window.location.hash;
	const writeUrl = (tab: GuideTab, push = false) => {
		const hash = routeFor(tab);
		if (window.location.hash !== hash) {
			try {
				window.history[push ? 'pushState' : 'replaceState'](null, '', hash);
			} catch {
				// Restricted storage/history must not prevent ordinary use of the guide.
			}
		}
		lastRouteHash = window.location.hash;
	};
	pushNavigation = tab => writeUrl(tab, true);
	document.querySelector('.skip-link')?.addEventListener('click', event => {
		event.preventDefault();
		const main = requireElement('main');
		main.focus();
		main.scrollIntoView({ block: 'start' });
	});
	writeNavigation = () => {
		writeUrl(activeTabId);
		for (const link of navbar.querySelectorAll<HTMLAnchorElement>('a[data-tab]')) {
			link.href = routeFor(guideTab(link.dataset.tab));
		}
		for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-guide-tab]')) {
			link.href = routeFor(guideTab(link.dataset.guideTab));
		}
		document.title = `${requireElement(`tab-${activeTabId}`).textContent!.trim()} — ${t('siteTitle')}`;
	};
	const restoreLocation = () => {
		if (window.location.hash === lastRouteHash) {
			return;
		}
		const route = parseGuideRoute(window.location.hash);
		if (!route) {
			// Content anchors and unknown fragments must not switch the active section.
			writeNavigation();
			return;
		}
		applyingRoute = true;
		try {
			if (
				route.selection &&
				(currentVersion !== route.selection.version ||
					currentCharacter !== route.selection.character ||
					(route.selection.version === 'dontstarve' &&
						(activeDlc.giants !== route.selection.dlc.giants ||
							activeDlc.shipwrecked !== route.selection.dlc.shipwrecked)))
			) {
				currentVersion = route.selection.version;
				if (currentVersion === 'dontstarve') {
					Object.assign(activeDlc, route.selection.dlc);
				}
				currentCharacter = route.selection.character;
				setMode();
			}
			if (route.ingredients) {
				pickerRestorers[0](route.ingredients);
			}
			if (route.inventory) {
				personalUI?.shareInventory(route.inventory);
			}
			setTab(route.tab);
			if (route.tab === 'foodlist') {
				highlightFoods(route.highlight ?? '');
			}
			if (route.tab === 'crockpot') {
				highlightRecipes(route.highlight ?? '');
			}
		} finally {
			applyingRoute = false;
		}
		saveState();
	};
	window.addEventListener('popstate', restoreLocation);
	window.addEventListener('hashchange', restoreLocation);
	document.addEventListener('foodguide:localechange', () => {
		if (initialized) {
			writeNavigation();
		}
	});
	if (initialRoute?.tab === 'foodlist' && initialRoute.highlight) {
		highlightFoods(initialRoute.highlight);
	}
	if (initialRoute?.tab === 'crockpot' && initialRoute.highlight) {
		highlightRecipes(initialRoute.highlight);
	}
	personalUI = createPersonalDataUI({
		theme: themeController,
		getTabStorage: () => tabStorage,
		legacyInventory: (savedState.pickers?.[1] ?? [])
			.map(id => (id ? getSavedFood(food, id)?.key : undefined))
			.filter((id): id is string => !!id),
		validIngredient: id => !!getCollectionItem(food, id),
		validDish: dish => {
			const selection = dish.selection;
			const dishMode = calculateModeMask(
				selection.version,
				selection.dlc,
				selection.character,
				gameVersions,
				dlcOptions,
				characters,
			);
			const dishChar = calculateCharMask(
				selection.character,
				selection.version,
				selection.dlc,
				characters,
			);
			return dish.ingredients.every(id => {
				const item = resolveIngredient(id, dishMode, dishChar);
				return !!item && !item.uncookable;
			});
		},
		projectIngredient: id => resolveIngredient(id, modeMask, charMask)?.key,
		showInventory: ids => pickerRestorers[1](ids),
		getPot: () => (captureState().pickers?.[0] ?? []).filter((id): id is string => id !== null),
		getSelection: () => restoreGameSelection(captureState()),
		getDishName: () => {
			const items = (captureState().pickers?.[0] ?? [])
				.map(id => (id ? getCollectionItem(food, id) : undefined))
				.filter((item): item is Food => !!item);
			if (items.length !== 4) {
				return t('cookbookDishDefault');
			}
			return winningRecipes(getRecipes(items)).map(itemName).join(' / ');
		},
		loadDish: dish => {
			currentVersion = dish.selection.version;
			Object.assign(activeDlc, dish.selection.dlc);
			currentCharacter = dish.selection.character;
			setMode();
			pickerRestorers[0](dish.ingredients);
			setTab('simulator');
			requireElement('ingredients').querySelector<HTMLButtonElement>('button')?.focus();
			saveState();
		},
		previewDish: previewCookbookDish,
		getShareRoute: () => routeStateFor(activeTabId, true),
	});
	if (initialRoute?.inventory) {
		personalUI.shareInventory(initialRoute.inventory);
	}
	initialized = true;
	saveState();
	requireElement('main').removeAttribute('aria-busy');
})();
