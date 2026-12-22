import assert from 'node:assert/strict';
import { test } from 'node:test';
import { characters, defaultStatMultipliers, dlcOptions, gameVersions } from '../html/constants.js';
import { food } from '../html/food.js';
import { adjustedStat, cookedStatChange } from '../html/food-stats.js';
import {
	calculateModeMask,
	getActiveMultipliers,
	getCharacterFoodModifiers,
} from '../html/mode-utils.js';

const contextFor = (version, character = null, dlc = {}) => ({
	statMultipliers: getActiveMultipliers(
		version,
		dlc,
		character,
		characters,
		defaultStatMultipliers,
	),
	modifyItem: getCharacterFoodModifiers(character, characters).modifyItem,
	modeMask: calculateModeMask(version, dlc, character, gameVersions, dlcOptions, characters),
});
const changes = (item, context) =>
	['health', 'hunger', 'sanity'].map(key => cookedStatChange(item, key, context));

test('cooking changes use the raw and cooked multipliers even when base stats match', () => {
	const warly = contextFor('dontstarve', 'warly', { shipwrecked: true });
	assert.equal(food.meat.hunger, food.meat.cook.hunger);
	assert.equal(adjustedStat(food.meat, 'hunger', warly), 17.5);
	assert.deepEqual(changes(food.meat, warly), [2, 5, 7]);
	assert.deepEqual(changes(food.meat, contextFor('dontstarve')), [2, 0, 10]);
});

test('character rules remove cooking changes that make no difference to them', () => {
	assert.deepEqual(changes(food.meat, contextFor('together', 'webber')), [0, 0, 0]);
	assert.deepEqual(changes(food.carrot, contextFor('together', 'wigfrid')), [0, 0, 0]);
	assert.deepEqual(changes(food.carrot, contextFor('together')), [2, 0, 0]);
});

test('missing stats stay distinct from zero and uncooked items have no change', () => {
	const context = contextFor('together');
	assert.equal(Number.isNaN(adjustedStat({ preparationType: 'raw' }, 'health', context)), true);
	assert.equal(adjustedStat({ preparationType: 'raw', health: 0 }, 'health', context), 0);
	assert.equal(cookedStatChange({ preparationType: 'raw', health: 5 }, 'health', context), 0);
});
