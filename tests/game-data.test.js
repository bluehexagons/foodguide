/**
 * Values checked against the game scripts. Sources and revisions: docs/data.md.
 *
 * The rule check below evaluates displayed quantities strictly. The `test()` on
 * a requirement only reports presence, because the picker uses it for suggestions.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
	food,
	recipes,
	matchesMode,
	ANY_FORM,
	COMPARE,
	GIANTS,
	HAMLET,
	NAME,
	SHIPWRECKED,
	SPECIFIC,
	TAG,
	TOGETHER,
	VANILLA,
	WARLY,
	total_day_time as day,
} from '../html/foodguide-data.js';
import { cookingIngredientReplacements } from '../html/ingredient-cooking.js';
import { updateFoodRecipes } from '../html/recipes.js';

const list = collection => collection.filter(() => true);
const tagNames =
	'fruit veggie meat egg fish magic decoration inedible monster sweetener fat dairy jellyfish antihistamine filter bug bone seed frozen'.split(
		' ',
	);
const pot = foods => {
	const names = {};
	const tags = {};
	for (const item of foods) {
		names[item.id] = (names[item.id] || 0) + 1;
		for (const tag of tagNames) {
			if (item[tag]) {
				tags[tag] = (tags[tag] || 0) + Number(item[tag]);
			}
		}
	}
	return [names, tags];
};
const amount = (requirement, names, tags) =>
	requirement.tag
		? tags[requirement.tag] || 0
		: Object.keys(names)
				.filter(id => requirement.test(null, { [id]: 1 }, {}))
				.reduce((total, id) => total + names[id], 0);
const satisfied = (requirement, names, tags) => {
	if (requirement.item) {
		return !satisfied(requirement.item, names, tags);
	}
	if (requirement.item1) {
		const parts = [requirement.item1, requirement.item2];
		return requirement.operator === 'or'
			? parts.some(part => satisfied(part, names, tags))
			: parts.every(part => satisfied(part, names, tags));
	}
	return Boolean(requirement.qty.test(amount(requirement, names, tags)));
};
const positive = requirement =>
	requirement.item
		? []
		: requirement.item1
			? [...positive(requirement.item1), ...positive(requirement.item2)]
			: [requirement];

const assertStats = (collection, key, expected) => {
	const item = collection[key];
	assert.ok(item, key);
	for (const [stat, value] of Object.entries(expected)) {
		assert.equal(item[stat], value, `${key} ${stat}`);
	}
};

describe('recipe requirements', () => {
	test('displayed requirements agree with the cooking rule for every recipe', () => {
		let seed = 20261229;
		const random = max => {
			seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
			return Math.floor((seed / 0x80000000) * max);
		};
		const single = VANILLA | GIANTS | SHIPWRECKED | HAMLET;
		const problems = [];
		for (const mask of [TOGETHER, single]) {
			const foods = food.filter(item => !item.uncookable && item.modeMask & mask);
			for (const recipe of recipes.filter(item => item.modeMask & mask)) {
				const wanted = recipe.requirements.flatMap(positive);
				const candidates = wanted.map(requirement =>
					foods.filter(item =>
						satisfied({ ...requirement, qty: COMPARE('>', 0) }, ...pot([item])),
					),
				);
				let matched = 0;
				for (let i = 0; i < 1500; i++) {
					const chosen = Array.from({ length: 4 }, () => {
						const pool =
							wanted.length && random(4) ? candidates[random(wanted.length)] : foods;
						return pool[random(pool.length)];
					});
					const [names, tags] = pot(chosen);
					const cooks = Boolean(recipe.test(null, names, tags));
					matched += Number(cooks);
					if (cooks !== recipe.requirements.every(item => satisfied(item, names, tags))) {
						problems.push(
							`${recipe.key}: ${chosen.map(item => item.id).join(', ')} ${cooks ? 'cooks but is shown as invalid' : 'is shown as valid but does not cook'}`,
						);
						break;
					}
				}
				if (!matched && !problems.some(problem => problem.startsWith(`${recipe.key}:`))) {
					problems.push(`${recipe.key}: no sampled pot cooks it`);
				}
			}
		}
		assert.deepEqual(problems, []);
	});

	test('ANY_FORM accepts cooked and dried variants while NAME stops at cooked', () => {
		const dried = { kelp_dried: 2 };
		assert.equal(ANY_FORM('kelp').test(null, { kelp: 1, kelp_cooked: 1, ...dried }, {}), 4);
		assert.equal(NAME('kelp').test(null, dried, {}), 0);
		assert.equal(SPECIFIC('kelp').test(null, dried, {}), undefined);
		assert.match(String(ANY_FORM('kelp', COMPARE('=', 2))), /dried_kelp_fronds\.png\]=2$/);
		assert.doesNotMatch(String(NAME('kelp')), /dried/);
		assert.equal(TAG('fish').test(null, {}, { fish: 1 }), 1);
	});

	test('fish rules out Ratatouille and Fruit Medley in Shipwrecked and Hamlet', () => {
		const { limpets, seaweed, watermelon, coffeebeans_cooked: beans } = food;
		assert.ok(!recipes.ratatouille.test(null, ...pot([seaweed, seaweed, seaweed, limpets])));
		assert.ok(recipes.ratatouille.test(null, ...pot([seaweed, seaweed, seaweed, seaweed])));
		assert.ok(!recipes.fruitmedley.test(null, ...pot([watermelon, beans, beans, limpets])));
		assert.ok(recipes.fruitmedley.test(null, ...pot([watermelon, beans, beans, beans])));
	});

	test('Ceviche rejects twigs and eggs in DST', () => {
		const base = [food.fishmeat, food.fishmeat, food['ice@together']];
		assert.ok(recipes.ceviche_dst.test(null, ...pot([...base, food['ice@together']])));
		for (const filler of ['twigs@together', 'bird_egg@together', 'wx78_foodbrick']) {
			assert.ok(!recipes.ceviche_dst.test(null, ...pot([...base, food[filler]])), filler);
		}
	});
});

describe('recipe values', () => {
	const expected = {
		kabobs_dst: { temperature: 40, temperatureduration: 15 },
		bonestew_dst: { temperature: undefined, temperatureduration: undefined },
		unagi_dst: { hunger: 37.5, foodtype: 'meat' },
		unagi: { hunger: 18.75, foodtype: 'meat' },
		wetgoop_dst: { priority: -10 },
		salsa: { health: 3 },
		barnaclesushi: { sanity: 15 },
		barnaclinguine: { health: 30 },
		sweettea: { foodtype: 'veggie' },
		koalefig_trunk: { hunger: 150, sanity: 15, perish: 15 * day },
		figkabab: { hunger: 37.5, sanity: 10 },
		frognewton: { health: 20, hunger: 25, sanity: 5, temperature: 40, temperatureduration: 15 },
		gummy_cake: { health: -3 },
		taffy: { foodtype: 'veggie' },
		taffy_dst: { foodtype: 'goodies' },
		icecream: { foodtype: 'veggie' },
		icecream_dst: { foodtype: 'goodies' },
		shroombait: {
			health: -20,
			hunger: 18.75,
			sanity: -15,
			perish: 15 * day,
			cooktime: 1,
			priority: 30,
			foodtype: 'meat',
			modeMask: TOGETHER,
			charMask: 0,
		},
	};
	for (const [key, stats] of Object.entries(expected)) {
		test(key, () => assertStats(recipes, key, stats));
	}

	test('Stuffed Night Cap needs two raw Moon Shrooms and raw Monster Meat', () => {
		const { moon_mushroom: shroom, moon_mushroom_cooked: cooked } = food;
		const [monster, filler] = [food['monstermeat@together'], food['ice@together']];
		const cooks = (...foods) => Boolean(recipes.shroombait.test(null, ...pot(foods)));
		assert.ok(cooks(shroom, shroom, monster, filler));
		assert.ok(!cooks(shroom, cooked, monster, filler));
		assert.ok(!cooks(shroom, shroom, food['monstermeat_cooked@together'], filler));
	});
});

describe('food values', () => {
	const raw = (health, hunger, sanity, days) => ({
		health,
		hunger,
		sanity,
		perish: days === undefined ? undefined : days * day,
	});
	const expected = {
		// Don't Starve Together
		fishmeat: raw(8, 25, 0, 3),
		fishmeat_cooked: raw(8, 25, 0, 6),
		fishmeat_dried: { ...raw(30, 25, 15, 15), meat: 1, fish: 1 },
		fishmeat_small_dried: { ...raw(15, 12.5, 20, 15), meat: 0.5, fish: 0.5 },
		'fish@together': { meat: 1, fish: 1 },
		'fish_cooked@together': { meat: 1, fish: 1 },
		'wormlight@together': raw(11, 25, -10, 10),
		phlegm: raw(0, 12.5, -15),
		forgetmelots: raw(0, 0, 1, 3),
		ancientfruit_nightvision: { ...raw(-8, 12.5, -20, 6), fruit: 1 },
		ancientfruit_nightvision_cooked: { ...raw(-3, 18.75, -5, 3), fruit: 1 },
		mitegland: { ...raw(8, 18.75, -10, 6), meat: 0.5, monster: 0.5 },
		mitegland_cooked: { ...raw(20, 25, -5, 6), meat: 0.5, monster: 0.5 },
		wx78_foodbrick: { inedible: 1, health: undefined, hunger: undefined },
		firenettles: { ...raw(-3, 0, -5, 3), uncookable: true },
		tillweed: { ...raw(1, 0, 0, 6), uncookable: true },
		woby_treat: { ...raw(-1, 9.375, -5), uncookable: true },
		antchovies: { ...raw(0, 9.375, 0), uncookable: true },
		petals_dried: { ...raw(1, 0, 1), decoration: 1 },
		petals_evil_dried: { ...raw(1, 0, -5), decoration: 1, magic: 0.5 },
		foliage_dried: { ...raw(1, 0, 0), decoration: 1 },
		succulent_picked_dried: { ...raw(8, 0, 0), decoration: 1 },
		firenettles_dried: { ...raw(-3, 0, -5), decoration: 1 },
		tillweed_dried: { ...raw(8, 0, 0), decoration: 1 },
		moon_tree_blossom_dried: { ...raw(1, 0, 10), decoration: 1 },
		forgetmelots_dried: { ...raw(1, 0, 5), decoration: 1 },
		// Single player
		fish: { meat: 0.5, fish: 1 },
		wormlight: raw(11, 25, -10, 10),
		seaweed_dried: raw(3, 12.5, 10, 20),
		mussel_cooked: raw(1, 12.5, 0, 10),
		jellyfish_dried: raw(10, 25, 20, 20),
		fish_med: raw(1, 25, 0, 3),
		dead_swordfish: raw(1, 25, 0, 3),
		cutnettle: raw(10, 10, 0),
		froglegs_poison: raw(0, 12.5, -10, 6),
		froglegs_poison_cooked: raw(1, 12.5, 0, 10),
		dorsalfin: { inedible: 1, modeMask: SHIPWRECKED },
	};
	for (const [key, stats] of Object.entries(expected)) {
		test(key, () => assertStats(food, key, stats));
	}

	test('drying racks lead to the right product and time in each game', () => {
		const expectedDrying = {
			fishmeat_small: ['fishmeat_small_dried', 0.5],
			fishmeat: ['fishmeat_dried', 1],
			'eel@together': ['fishmeat_small_dried', 1],
			'fish@together': ['fishmeat_small_dried', 1],
			'froglegs@together': ['morsel_dried@together', 1],
			'petals@together': ['petals_dried', 1],
			'petals_evil@together': ['petals_evil_dried', 1],
			'foliage@together': ['foliage_dried', 1],
			succulent_picked: ['succulent_picked_dried', 1],
			moon_tree_blossom: ['moon_tree_blossom_dried', 1],
			forgetmelots: ['forgetmelots_dried', 1],
			firenettles: ['firenettles_dried', 1],
			tillweed: ['tillweed_dried', 1],
			eel: ['morsel_dried', 1],
			fish: ['morsel_dried', 1],
			froglegs: ['morsel_dried', 1],
			froglegs_poison: ['morsel_dried', 1],
			seaweed: ['seaweed_dried', 0.25],
		};
		for (const [key, [product, days]] of Object.entries(expectedDrying)) {
			assert.equal(food[key].dry?.key, product, key);
			assert.equal(food[key].drytime, days * day, key);
		}
		for (const key of ['petals', 'petals_evil', 'foliage']) {
			assert.equal(food[key].dry, undefined, `${key} only dries in DST`);
		}
		assert.equal(food.fishmeat_small_dried.wet, food.fishmeat_small);
		assert.equal(food.morsel_dried.wet, food.morsel);
	});

	test('cooked mandrake cannot enter the pot in either game', () => {
		assert.ok(food.mandrake_cooked.uncookable);
		assert.ok(food['mandrake_cooked@together'].uncookable);
	});

	test('Wigfrid can eat eggs and Shipwrecked seafood without Webber gaining raw meat', () => {
		for (const key of ['bird_egg', 'deerclopseyeball', 'limpets', 'jellyfish_dried', 'roe']) {
			assert.equal(food[key].foodtype, 'meat', key);
			assert.equal(food[key].ismeat, undefined, key);
		}
	});
});

describe('presentation of game data', () => {
	test('every food and recipe icon exists', () => {
		const missing = [...list(food), ...list(recipes)]
			.map(item => item.img)
			.filter(img => !existsSync(new URL(`../html/${img}`, import.meta.url)));
		assert.deepEqual(missing, []);
	});

	test('DST Wobsters use their own artwork and keep the Shipwrecked names', () => {
		for (const [dst, shipwrecked, img] of [
			['wobster', 'lobster', 'img/wobster_dst.png'],
			['wobster_dead', 'lobster_dead', 'img/dead_wobster_dst.png'],
			['wobster_cooked', 'lobster_cooked', 'img/delicious_wobster_dst.png'],
		]) {
			assert.equal(food[dst].img, img);
			assert.equal(food[dst].name, food[shipwrecked].name);
			assert.notEqual(food[dst].img, food[shipwrecked].img);
			assert.ok(!('image' in food[dst]));
		}
	});

	test('ingredient tags show amounts other than one', () => {
		updateFoodRecipes(
			recipes.filter(item => matchesMode(item.modeMask, TOGETHER, item.charMask, WARLY)),
		);
		const info = key => String(food[key].info);
		assert.match(info('petals_evil_dried'), /\[tag:magic\|[^\]]+\]\xd70\.5/);
		assert.match(info('petals_evil_dried'), /\[tag:decoration\|[^\]]+\](?!\xd7)/);
		assert.match(info('mitegland'), /\[tag:monster\|[^\]]+\]\xd70\.5/);
		assert.match(info('royal_jelly'), /\[tag:sweetener\|[^\]]+\]\xd73/);
		assert.match(info('monstermeat@together'), /\[tag:monster\|[^\]]+\](?!\xd7)/);
	});

	test('foods show their temperature effect like dishes do', () => {
		assert.match(String(food['ice@together'].info), /\[\|\]Provides -40 heat for 7\.5 sec/);
		assert.match(recipes.ceviche_dst.note, /Provides -40 heat for 10 sec/);
	});

	test('picker replacements refer to foods in the guide', () => {
		for (const [id, replacement] of Object.entries(cookingIngredientReplacements)) {
			assert.ok(food[id], id);
			assert.ok(food[replacement], replacement);
		}
	});
});
