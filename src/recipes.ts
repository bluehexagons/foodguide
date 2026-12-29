import type { Food, Recipe, RecipeDefinition, RecipeCollection } from './models.js';
import { initializeCollection } from './collection.js';
import {
	buff_food_temp_duration,
	calories_huge,
	calories_large,
	calories_med,
	calories_medsmall,
	calories_morehuge,
	calories_small,
	calories_superhuge,
	calories_tiny,
	cold_food_bonus_temp,
	food_temp_average,
	food_temp_brief,
	food_temp_long,
	healing_huge,
	healing_large,
	healing_med,
	healing_medlarge,
	healing_medsmall,
	healing_morehuge,
	healing_small,
	healing_superhuge,
	healing_tiny,
	hot_food_bonus_temp,
	modes,
	perish_fast,
	perish_fastish,
	perish_med,
	perish_one_day,
	perish_preserved,
	perish_slow,
	perish_superfast,
	sanity_huge,
	sanity_large,
	sanity_med,
	sanity_medlarge,
	sanity_small,
	sanity_tiny,
	total_day_time,
} from './constants.js';
import { food } from './food.js';
import { AND, ANY_FORM, COMPARE, NAME, NOT, OR, SPECIFIC, TAG } from './functions.js';
import { applyModeMetadata } from './mode-utils.js';
import { formatDuration, formatNumber, resolveNote, t, tagLabel } from './strings.js';
import { makeLinkable, numericTags } from './utils.js';

const definitions: Record<string, RecipeDefinition> = {
	//--------------------------------------------------------------------------------\\
	//	                       DON'T STARVE VANILLA RECIPES                           \\
	//--------------------------------------------------------------------------------\\

	butterflymuffin: {
		name: 'Butter Muffin',
		test: (cooker, names, tags) => {
			return names.butterflywings && !tags.meat && tags.veggie;
		},
		requires: 'Butterfly Wings, veggie',
		requirements: [NAME('butterflywings'), NOT(TAG('meat')), TAG('veggie')],
		priority: 1,
		weight: 1,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
	},
	frogglebunwich: {
		name: 'Froggle Bunwich',
		test: (cooker, names, tags) => {
			return (names.froglegs || names.froglegs_cooked) && tags.veggie;
		},
		requirements: [NAME('froglegs'), TAG('veggie')],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
	},
	taffy: {
		name: 'Taffy',
		test: (cooker, names, tags) => {
			return tags.sweetener && tags.sweetener >= 3 && !tags.meat;
		},
		requirements: [TAG('sweetener', COMPARE('>=', 3)), NOT(TAG('meat'))],
		priority: 10,
		foodtype: 'veggie',
		health: -healing_small,
		hunger: calories_small * 2,
		perish: perish_slow,
		sanity: sanity_med,
		cooktime: 2,
		tags: ['honeyed'],
	},
	pumpkincookie: {
		name: 'Pumpkin Cookie',
		test: (cooker, names, tags) => {
			return (names.pumpkin || names.pumpkin_cooked) && tags.sweetener && tags.sweetener >= 2;
		},
		requirements: [NAME('pumpkin'), TAG('sweetener', COMPARE('>=', 2))],
		priority: 10,
		foodtype: 'veggie',
		health: 0,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		tags: ['honeyed'],
	},
	stuffedeggplant: {
		name: 'Stuffed Eggplant',
		test: (cooker, names, tags) => {
			return (names.eggplant || names.eggplant_cooked) && tags.veggie && tags.veggie > 1;
		},
		requirements: [NAME('eggplant'), TAG('veggie', COMPARE('>', 1))],
		priority: 1,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 2,
	},
	fishsticks: {
		name: 'Fishsticks',
		test: (cooker, names, tags) => {
			return tags.fish && names.twigs && tags.inedible && tags.inedible <= 1;
		},
		requirements: [
			TAG('fish'),
			SPECIFIC('twigs'),
			TAG('inedible'),
			TAG('inedible', COMPARE('<=', 1)),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 2,
	},
	honeynuggets: {
		name: 'Honey Nuggets',
		test: (cooker, names, tags) => {
			return names.honey && tags.meat && tags.meat <= 1.5 && !tags.inedible;
		},
		requirements: [
			SPECIFIC('honey'),
			TAG('meat'),
			TAG('meat', COMPARE('<=', 1.5)),
			NOT(TAG('inedible')),
		],
		priority: 2,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		tags: ['honeyed'],
	},
	honeyham: {
		name: 'Honey Ham',
		test: (cooker, names, tags) => {
			return names.honey && tags.meat && tags.meat > 1.5 && !tags.inedible;
		},
		requirements: [SPECIFIC('honey'), TAG('meat', COMPARE('>', 1.5)), NOT(TAG('inedible'))],
		priority: 2,
		foodtype: 'meat',
		health: healing_medlarge,
		hunger: calories_huge,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 2,
		tags: ['honeyed'],
	},
	dragonpie: {
		name: 'Dragonpie',
		test: (cooker, names, tags) => {
			return (names.dragonfruit || names.dragonfruit_cooked) && !tags.meat;
		},
		requirements: [NAME('dragonfruit'), NOT(TAG('meat'))],
		priority: 1,
		foodtype: 'veggie',
		health: healing_large,
		hunger: calories_huge,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 2,
	},
	kabobs: {
		name: 'Kabobs',
		test: (cooker, names, tags) => {
			return (
				tags.meat &&
				names.twigs &&
				(!tags.monster || tags.monster <= 1) &&
				tags.inedible &&
				tags.inedible <= 1
			);
		},
		requirements: [
			TAG('meat'),
			SPECIFIC('twigs'),
			OR(NOT(TAG('monster')), TAG('monster', COMPARE('<=', 1))),
			TAG('inedible'),
			TAG('inedible', COMPARE('<=', 1)),
		],
		priority: 5,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
	},
	mandrakesoup: {
		name: 'Mandrake Soup',
		test: (cooker, names, _tags) => {
			return names.mandrake;
		},
		requirements: [SPECIFIC('mandrake')],
		priority: 10,
		foodtype: 'veggie',
		health: healing_superhuge,
		hunger: calories_superhuge,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 3,
	},
	baconeggs: {
		name: 'Bacon and Eggs',
		test: (cooker, names, tags) => {
			return tags.egg && tags.egg > 1 && tags.meat && tags.meat > 1 && !tags.veggie;
		},
		requirements: [
			TAG('egg', COMPARE('>', 1)),
			TAG('meat', COMPARE('>', 1)),
			NOT(TAG('veggie')),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_huge,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 2,
	},
	meatballs: {
		name: 'Meatballs',
		test: (cooker, names, tags) => {
			return tags.meat && !tags.inedible;
		},
		requirements: [TAG('meat'), NOT(TAG('inedible'))],
		priority: -1,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_small * 5,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.75,
	},
	bonestew: {
		name: 'Meaty Stew',
		test: (cooker, names, tags) => {
			return tags.meat && tags.meat >= 3 && !tags.inedible;
		},
		requirements: [TAG('meat', COMPARE('>=', 3)), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'meat',
		health: healing_small * 4,
		hunger: calories_large * 4,
		perish: perish_med,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 0.75,
	},
	perogies: {
		name: 'Pierogi',
		test: (cooker, names, tags) => {
			return tags.egg && tags.meat && tags.veggie && !tags.inedible;
		},
		requirements: [TAG('egg'), TAG('meat'), TAG('veggie'), NOT(TAG('inedible'))],
		priority: 5,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 1,
	},
	turkeydinner: {
		name: 'Turkey Dinner',
		test: (cooker, names, tags) => {
			return (
				names.drumstick &&
				names.drumstick > 1 &&
				tags.meat &&
				tags.meat > 1 &&
				(tags.veggie || tags.fruit)
			);
		},
		requirements: [
			SPECIFIC('drumstick', COMPARE('>', 1)),
			TAG('meat', COMPARE('>', 1)),
			OR(TAG('veggie'), TAG('fruit')),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_huge,
		perish: perish_fast,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 3,
	},
	ratatouille: {
		name: 'Ratatouille',
		test: (cooker, names, tags) => {
			return !tags.meat && !tags.fish && tags.veggie && !tags.inedible;
		},
		requirements: [NOT(TAG('meat')), NOT(TAG('fish')), TAG('veggie'), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 1,
	},
	jammypreserves: {
		name: 'Fist Full of Jam',
		test: (cooker, names, tags) => {
			return tags.fruit && !tags.meat && !tags.veggie && !tags.inedible;
		},
		requirements: [TAG('fruit'), NOT(TAG('meat')), NOT(TAG('veggie')), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small * 3,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
	},
	fruitmedley: {
		name: 'Fruit Medley',
		test: (cooker, names, tags) => {
			return tags.fruit && tags.fruit >= 3 && !tags.meat && !tags.veggie && !tags.fish;
		},
		requirements: [
			TAG('fruit', COMPARE('>=', 3)),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('fish')),
		],
		priority: 0,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_med,
		perish: perish_fast,
		sanity: sanity_tiny,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 0.5,
	},
	fishtacos: {
		name: 'Fish Tacos',
		test: (cooker, names, tags) => {
			return tags.fish && (names.corn || names.corn_cooked);
		},
		requirements: [TAG('fish'), NAME('corn')],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		tags: ['monstermeat'],
	},
	waffles: {
		name: 'Waffles',
		test: (cooker, names, tags) => {
			return names.butter && (names.berries || names.berries_cooked) && tags.egg;
		},
		requirements: [SPECIFIC('butter'), NAME('berries'), TAG('egg')],
		priority: 10,
		foodtype: 'veggie',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
	},
	monsterlasagna: {
		name: 'Monster Lasagna',
		monster: true,
		test: (cooker, names, tags) => {
			return tags.monster && tags.monster >= 2 && !tags.inedible;
		},
		requirements: [TAG('monster', COMPARE('>=', 2)), NOT(TAG('inedible'))],
		priority: 10,
		foodtype: 'meat',
		health: -healing_med,
		hunger: calories_large,
		perish: perish_fast,
		sanity: -sanity_medlarge,
		cooktime: 0.5,
	},
	powcake: {
		name: 'Powdercake',
		test: (cooker, names, _tags) => {
			return names.twigs && names.honey && (names.corn || names.corn_cooked);
		},
		requirements: [SPECIFIC('twigs'), SPECIFIC('honey'), NAME('corn')],
		priority: 10,
		foodtype: 'veggie',
		health: -healing_small,
		hunger: 0,
		perish: 9000000,
		sanity: 0,
		cooktime: 0.5,
		tags: ['honeyed'],
	},
	unagi: {
		name: 'Unagi',
		test: (cooker, names, _tags) => {
			return names.cutlichen && (names.eel || names.eel_cooked);
		},
		requirements: [SPECIFIC('cutlichen'), NAME('eel')],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_medsmall,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.5,
	},
	wetgoop: {
		name: 'Wet Goop',
		test: (_cooker, _names, _tags) => {
			return true;
		},
		requirements: [],
		trash: true,
		priority: -2,
		health: 0,
		hunger: 0,
		perish: perish_fast,
		sanity: 0,
		cooktime: 0.25,
	},

	//--------------------------------------------------------------------------------\\
	//	                    DON'T STARVE REIGN OF GIANTS RECIPES                      \\
	//--------------------------------------------------------------------------------\\

	flowersalad: {
		name: 'Flower Salad',
		test: (cooker, names, tags) => {
			return (
				names.cactusflower &&
				tags.veggie &&
				tags.veggie >= 2 &&
				!tags.meat &&
				!tags.inedible &&
				!tags.egg &&
				!tags.sweetener &&
				!tags.fruit
			);
		},
		requirements: [
			SPECIFIC('cactusflower'),
			TAG('veggie', COMPARE('>=', 2)),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
			NOT(TAG('sweetener')),
			NOT(TAG('fruit')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_large,
		hunger: calories_small,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'giants',
	},
	icecream: {
		name: 'Ice Cream',
		test: (cooker, names, tags) => {
			return (
				tags.frozen &&
				tags.dairy &&
				tags.sweetener &&
				!tags.meat &&
				!tags.veggie &&
				!tags.inedible &&
				!tags.egg
			);
		},
		requirements: [
			TAG('frozen'),
			TAG('dairy'),
			TAG('sweetener'),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: 0,
		hunger: calories_med,
		perish: perish_superfast,
		sanity: sanity_huge,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 0.5,
		mode: 'giants',
	},
	watermelonicle: {
		name: 'Melonsicle',
		test: (cooker, names, tags) => {
			return (
				names.watermelon &&
				tags.frozen &&
				names.twigs &&
				!tags.meat &&
				!tags.veggie &&
				!tags.egg
			);
		},
		requirements: [
			SPECIFIC('watermelon'),
			TAG('frozen'),
			SPECIFIC('twigs'),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('egg')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small,
		perish: perish_superfast,
		sanity: sanity_medlarge,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'giants',
	},
	trailmix: {
		name: 'Trail Mix',
		test: (cooker, names, tags) => {
			return (
				names.acorn_cooked &&
				tags.seed &&
				tags.seed >= 1 &&
				(names.berries || names.berries_cooked) &&
				tags.fruit &&
				tags.fruit >= 1 &&
				!tags.meat &&
				!tags.veggie &&
				!tags.egg &&
				!tags.dairy
			);
		},
		requirements: [
			SPECIFIC('acorn_cooked'),
			TAG('seed', COMPARE('>=', 1)),
			NAME('berries'),
			TAG('fruit', COMPARE('>=', 1)),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('egg')),
			NOT(TAG('dairy')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_medlarge,
		hunger: calories_small,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'giants',
	},
	hotchili: {
		name: 'Spicy Chili',
		test: (cooker, names, tags) => {
			return tags.meat && tags.veggie && tags.meat >= 1.5 && tags.veggie >= 1.5;
		},
		requirements: [TAG('meat', COMPARE('>=', 1.5)), TAG('veggie', COMPARE('>=', 1.5))],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: 0,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 0.5,
		mode: 'giants',
	},
	guacamole: {
		name: 'Guacamole',
		test: (cooker, names, tags) => {
			return names.mole && names.cactusmeat && !tags.fruit;
		},
		requirements: [SPECIFIC('mole'), SPECIFIC('cactusmeat'), NOT(TAG('fruit'))],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: 0,
		cooktime: 0.5,
		mode: 'giants',
	},

	//--------------------------------------------------------------------------------\\
	//	                    DON'T STARVE SHIPWRECKED RECIPES                          \\
	//--------------------------------------------------------------------------------\\

	californiaroll: {
		name: 'California Roll',
		test: (cooker, names, tags) => {
			return names.seaweed && names.seaweed === 2 && tags.fish && tags.fish >= 1;
		},
		requirements: [SPECIFIC('seaweed', COMPARE('=', 2)), TAG('fish', COMPARE('>=', 1))],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 0.5,
		mode: 'shipwrecked',
	},
	seafoodgumbo: {
		name: 'Seafood Gumbo',
		test: (cooker, names, tags) => {
			return tags.fish && tags.fish > 2;
		},
		requirements: [TAG('fish', COMPARE('>', 2))],
		priority: 10,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_medlarge,
		cooktime: 1,
		mode: 'shipwrecked',
	},
	bisque: {
		name: 'Bisque',
		test: (cooker, names, tags) => {
			return names.limpets && names.limpets === 3 && tags.frozen;
		},
		requirements: [SPECIFIC('limpets', COMPARE('=', 3)), TAG('frozen')],
		priority: 30,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_medsmall,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 1,
		mode: 'shipwrecked',
	},
	ceviche: {
		name: 'Ceviche',
		test: (cooker, names, tags) => {
			return tags.fish && tags.fish >= 2 && tags.frozen;
		},
		requirements: [TAG('fish', COMPARE('>=', 2)), TAG('frozen')],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_tiny,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'shipwrecked',
	},
	jellyopop: {
		name: 'Jelly-O Pop',
		test: (cooker, names, tags) => {
			return tags.jellyfish && tags.frozen && tags.inedible;
		},
		requirements: [TAG('jellyfish'), TAG('frozen'), TAG('inedible')],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_small,
		perish: perish_superfast,
		sanity: 0,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'shipwrecked',
	},
	bananapop: {
		name: 'Banana Pop',
		test: (cooker, names, tags) => {
			return names.cave_banana && tags.frozen && tags.inedible && !tags.meat && !tags.fish;
		},
		requirements: [
			SPECIFIC('cave_banana'),
			TAG('frozen'),
			TAG('inedible'),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
		],
		priority: 20,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_small,
		perish: perish_superfast,
		sanity: sanity_large,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'shipwrecked',
	},
	lobsterbisque: {
		name: 'Wobster Bisque',
		test: (cooker, names, tags) => {
			return names.lobster && tags.frozen;
		},
		requirements: [SPECIFIC('lobster'), TAG('frozen')],
		priority: 30,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 0.5,
		mode: 'shipwrecked',
	},
	lobsterdinner: {
		name: 'Wobster Dinner',
		test: (cooker, names, tags) => {
			return names.lobster && names.butter && !tags.meat && !tags.frozen;
		},
		requirements: [
			SPECIFIC('lobster'),
			SPECIFIC('butter'),
			NOT(TAG('meat')),
			NOT(TAG('frozen')),
		],
		priority: 25,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_huge,
		cooktime: 1,
		mode: 'shipwrecked',
	},
	sharkfinsoup: {
		name: 'Shark Fin Soup',
		test: (cooker, names, _tags) => {
			return names.shark_fin;
		},
		requirements: [SPECIFIC('shark_fin')],
		priority: 20,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_small,
		perish: perish_med,
		sanity: -sanity_small,
		cooktime: 1,
		noteKey: 'noteGivesNaughtiness',
		noteParams: { amount: 10 },
		mode: 'shipwrecked',
	},
	surfnturf: {
		name: "Surf 'n' Turf",
		test: (cooker, names, tags) => {
			return tags.meat && tags.meat >= 2.5 && tags.fish && tags.fish >= 1.5 && !tags.frozen;
		},
		requirements: [
			TAG('meat', COMPARE('>=', 2.5)),
			TAG('fish', COMPARE('>=', 1.5)),
			NOT(TAG('frozen')),
		],
		priority: 30,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_large,
		cooktime: 1,
		mode: 'shipwrecked',
	},
	coffee: {
		name: 'Coffee',
		test: (cooker, names, tags) => {
			return (
				names.coffeebeans_cooked &&
				(names.coffeebeans_cooked === 4 ||
					(names.coffeebeans_cooked === 3 && (tags.dairy || tags.sweetener)))
			);
		},
		requirements: [
			OR(
				SPECIFIC('coffeebeans_cooked', COMPARE('=', 4)),
				AND(
					SPECIFIC('coffeebeans_cooked', COMPARE('=', 3)),
					OR(TAG('dairy'), TAG('sweetener')),
				),
			),
		],
		priority: 30,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_tiny,
		perish: perish_med,
		sanity: -sanity_tiny,
		cooktime: 0.5,
		noteKey: 'noteSpeedBonusForSecondsDays',
		noteParams: { speed: 5, percent: '+83%', seconds: 240, days: 0.5 },
		mode: 'shipwrecked',
	},
	tropicalbouillabaisse: {
		name: 'Tropical Bouillabaisse',
		test: (cooker, names, tags) => {
			return (
				(names.fish3 || names.fish3_cooked) &&
				(names.fish4 || names.fish4_cooked) &&
				(names.fish5 || names.fish5_cooked) &&
				tags.veggie
			);
		},
		requirements: [NAME('fish3'), NAME('fish4'), NAME('fish5'), TAG('veggie')],
		priority: 35,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		note: 'Removes 3 heat, and for 30 seconds, dries 1/s and adds 2 bonus speed (+33%)',
		mode: 'shipwrecked',
	},
	caviar: {
		name: 'Caviar',
		test: (cooker, names, tags) => {
			return (names.roe || names.roe_cooked === 3) && tags.veggie;
		},
		requirements: [OR(SPECIFIC('roe'), SPECIFIC('roe_cooked', COMPARE('=', 3))), TAG('veggie')],
		priority: 20,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_small,
		perish: perish_med,
		sanity: sanity_large,
		cooktime: 2,
		mode: 'shipwrecked',
	},

	//--------------------------------------------------------------------------------\\
	//	                        DON'T STARVE WARLY RECIPES                            \\
	//--------------------------------------------------------------------------------\\

	sweetpotatosouffle: {
		name: 'Sweet Potato Souffle',
		test: (cooker, names, tags) => {
			return names.sweet_potato && names.sweet_potato === 2 && tags.egg && tags.egg >= 2;
		},
		requirements: [SPECIFIC('sweet_potato', COMPARE('=', 2)), TAG('egg', COMPARE('>=', 2))],
		priority: 30,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'warly',
	},
	monstertartare: {
		name: 'Monster Tartare',
		test: (cooker, names, tags) => {
			return tags.monster && tags.monster >= 2 && tags.egg && tags.veggie;
		},
		requirements: [TAG('monster', COMPARE('>=', 2)), TAG('egg'), TAG('veggie')],
		priority: 30,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 2,
		mode: 'warly',
	},
	freshfruitcrepes: {
		name: 'Fresh Fruit Crepes',
		test: (cooker, names, tags) => {
			return tags.fruit && tags.fruit >= 1.5 && names.butter && names.honey;
		},
		requirements: [TAG('fruit', COMPARE('>=', 1.5)), SPECIFIC('butter'), SPECIFIC('honey')],
		priority: 30,
		foodtype: 'veggie',
		health: healing_huge,
		hunger: calories_superhuge,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'warly',
	},
	musselbouillabaise: {
		name: 'Mussel Bouillabaise',
		test: (cooker, names, tags) => {
			return names.mussel && names.mussel === 2 && tags.veggie && tags.veggie >= 2;
		},
		requirements: [SPECIFIC('mussel', COMPARE('=', 2)), TAG('veggie', COMPARE('>=', 2))],
		priority: 30,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'warly',
	},

	//--------------------------------------------------------------------------------\\
	//	                       DON'T STARVE HAMLET RECIPES                            \\
	//--------------------------------------------------------------------------------\\

	meated_nettle: {
		name: 'Meated Nettles',
		test: (cooker, names, tags) => {
			return tags.antihistamine && tags.antihistamine >= 2 && tags.meat && tags.meat >= 1;
		},
		requirements: [TAG('antihistamine', COMPARE('>=', 2)), TAG('meat', COMPARE('>=', 1))],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_fastish,
		sanity: sanity_tiny,
		cooktime: 1,
		noteKey: 'noteHayfeverSecondsDays',
		noteParams: { seconds: 600, days: 1.25 },
		mode: 'hamlet',
	},
	nettlelosange: {
		name: 'Nettle Rolls',
		test: (cooker, names, tags) => {
			return tags.antihistamine && tags.antihistamine >= 3;
		},
		requirements: [TAG('antihistamine', COMPARE('>=', 3))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_med,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		noteKey: 'noteHayfeverSecondsDays',
		noteParams: { seconds: 720, days: 1.5 },
		mode: 'hamlet',
	},
	snakebonesoup: {
		name: 'Snake Bone Soup',
		test: (cooker, names, tags) => {
			return tags.bone && tags.bone >= 2 && tags.meat && tags.meat >= 2;
		},
		requirements: [TAG('bone', COMPARE('>=', 2)), TAG('meat', COMPARE('>=', 2))],
		priority: 20,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 1,
		mode: 'hamlet',
	},
	tea: {
		name: 'Tea',
		test: (cooker, names, tags) => {
			return (
				tags.filter &&
				tags.filter >= 2 &&
				tags.sweetener &&
				!tags.meat &&
				!tags.veggie &&
				!tags.inedible
			);
		},
		requirements: [
			TAG('filter', COMPARE('>=', 2)),
			TAG('sweetener'),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('inedible')),
		],
		priority: 25,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small,
		perish: perish_one_day,
		sanity: sanity_large,
		temperaturebump: 15,
		cooktime: 0.5,
		rot: 'icedtea',
		noteKey: 'noteSpeedBonusForSeconds',
		noteParams: { speed: 2.5, percent: '+42%', seconds: 120 },
		mode: 'hamlet',
	},
	icedtea: {
		name: 'Iced Tea',
		test: (cooker, names, tags) => {
			return tags.filter && tags.filter >= 2 && tags.sweetener && tags.frozen;
		},
		requirements: [TAG('filter', COMPARE('>=', 2)), TAG('sweetener'), TAG('frozen')],
		priority: 30,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small,
		perish: perish_fast,
		sanity: sanity_large,
		temperaturebump: -10,
		cooktime: 0.5,
		noteKey: 'noteSpeedBonusForSeconds',
		noteParams: { speed: 1.7, percent: '+28%', seconds: 80 },
		mode: 'hamlet',
	},
	asparagussoup: {
		name: 'Asparagus Soup',
		test: (cooker, names, tags) => {
			return (names.asparagus || names.asparagus_cooked) && tags.veggie && tags.veggie > 1;
		},
		requirements: [NAME('asparagus'), TAG('veggie', COMPARE('>', 1))],
		priority: 10,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_medsmall,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'hamlet',
	},
	spicyvegstinger: {
		name: 'Spicy Vegetable Stinger',
		test: (cooker, names, tags) => {
			return (
				(names.asparagus ||
					names.asparagus_cooked ||
					names.radish ||
					names.radish_cooked) &&
				tags.veggie &&
				tags.veggie > 2 &&
				tags.frozen &&
				!tags.meat
			);
		},
		requirements: [
			OR(NAME('asparagus'), NAME('radish')),
			TAG('veggie', COMPARE('>', 2)),
			TAG('frozen'),
			NOT(TAG('meat')),
		],
		priority: 15,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		perish: perish_slow,
		sanity: sanity_large,
		cooktime: 0.5,
		mode: 'hamlet',
	},
	feijoada: {
		name: 'Feijoada',
		test: (cooker, names, tags) => {
			return tags.meat && (names.jellybug || 0) + (names.jellybug_cooked || 0) === 3;
		},
		requirements: [TAG('meat'), NAME('jellybug', COMPARE('=', 3))],
		priority: 30,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_huge,
		perish: perish_fastish,
		sanity: sanity_med,
		cooktime: 3.5,
		mode: 'hamlet',
	},
	steamedhamsandwich: {
		name: 'Steamed Ham Sandwich',
		test: (cooker, names, tags) => {
			return (
				(names.meat || names.meat_cooked) &&
				tags.veggie &&
				tags.veggie >= 2 &&
				names.foliage
			);
		},
		requirements: [NAME('meat'), TAG('veggie', COMPARE('>=', 2)), SPECIFIC('foliage')],
		priority: 5,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'hamlet',
	},
	hardshell_tacos: {
		name: 'Hard Shell Tacos',
		test: (cooker, names, tags) => {
			return names.weevole_carapace === 2 && tags.veggie;
		},
		requirements: [SPECIFIC('weevole_carapace', COMPARE('=', 2)), TAG('veggie')],
		priority: 1,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 1,
		mode: 'hamlet',
	},
	gummy_cake: {
		name: 'Gummy Cake',
		test: (cooker, names, tags) => {
			return (names.slugbug || names.slugbug_cooked) && tags.sweetener;
		},
		requirements: [NAME('slugbug'), TAG('sweetener')],
		priority: 1,
		foodtype: 'meat',
		health: -healing_small,
		hunger: calories_superhuge,
		perish: perish_preserved,
		sanity: -sanity_tiny,
		cooktime: 2,
		mode: 'hamlet',
	},

	//--------------------------------------------------------------------------------\\
	//	                   DON'T STARVE TOGETHER PORTED RECIPES                       \\
	//--------------------------------------------------------------------------------\\

	//KEEP IN MIND THAT PORTED INGREDIENTS FROM DS + DLCs ARE TO HAVE _dst ADDED TO THE END TO ENSURE THAT THE PROPER INGREDIENT DATA IS BEING USED
	//_dst isn't needed for the recipe names but is added for identification purposes so people know they are looking at the right recipe, as some recipes are different in DST
	//It's annoying that I couldn't make all dst ingredients have the _dst suffix, but at least the many issues with this program gets resolved.

	butterflymuffin_dst: {
		name: 'Butter Muffin',
		test: (cooker, names, tags) => {
			return (
				(names.butterflywings || names.moonbutterflywings) &&
				!tags.meat &&
				tags.veggie &&
				tags.veggie >= 0.5
			);
		},
		requires: 'Butterfly Wings, veggie',
		requirements: [
			OR(NAME('butterflywings'), NAME('moonbutterflywings')),
			NOT(TAG('meat')),
			TAG('veggie', COMPARE('>=', 0.5)),
		],
		priority: 1,
		weight: 1,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	frogglebunwich_dst: {
		name: 'Froggle Bunwich',
		test: (cooker, names, tags) => {
			return (names.froglegs || names.froglegs_cooked) && tags.veggie && tags.veggie >= 0.5;
		},
		requirements: [NAME('froglegs'), TAG('veggie', COMPARE('>=', 0.5))],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	taffy_dst: {
		name: 'Taffy',
		test: (cooker, names, tags) => {
			return tags.sweetener && tags.sweetener >= 3 && !tags.meat;
		},
		requirements: [TAG('sweetener', COMPARE('>=', 3)), NOT(TAG('meat'))],
		priority: 10,
		foodtype: 'goodies',
		health: -healing_small,
		hunger: calories_small * 2,
		perish: perish_slow,
		sanity: sanity_med,
		cooktime: 2,
		tags: ['honeyed'],
		mode: 'together',
	},
	pumpkincookie_dst: {
		name: 'Pumpkin Cookie',
		test: (cooker, names, tags) => {
			return (names.pumpkin || names.pumpkin_cooked) && tags.sweetener && tags.sweetener >= 2;
		},
		requirements: [NAME('pumpkin'), TAG('sweetener', COMPARE('>=', 2))],
		priority: 10,
		foodtype: 'veggie',
		health: 0,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		tags: ['honeyed'],
		mode: 'together',
	},
	stuffedeggplant_dst: {
		name: 'Stuffed Eggplant',
		test: (cooker, names, tags) => {
			return (names.eggplant || names.eggplant_cooked) && tags.veggie && tags.veggie > 1;
		},
		requirements: [NAME('eggplant'), TAG('veggie', COMPARE('>', 1))],
		priority: 1,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 2,
		mode: 'together',
	},
	fishsticks_dst: {
		name: 'Fishsticks',
		test: (cooker, names, tags) => {
			return tags.fish && names.twigs && tags.inedible && tags.inedible <= 1;
		},
		requirements: [
			TAG('fish'),
			SPECIFIC('twigs'),
			TAG('inedible'),
			TAG('inedible', COMPARE('<=', 1)),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	honeynuggets_dst: {
		name: 'Honey Nuggets',
		test: (cooker, names, tags) => {
			return names.honey && tags.meat && tags.meat <= 1.5 && !tags.inedible;
		},
		requirements: [
			SPECIFIC('honey'),
			TAG('meat'),
			TAG('meat', COMPARE('<=', 1.5)),
			NOT(TAG('inedible')),
		],
		priority: 2,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		tags: ['honeyed'],
		mode: 'together',
	},
	honeyham_dst: {
		name: 'Honey Ham',
		test: (cooker, names, tags) => {
			return names.honey && tags.meat && tags.meat > 1.5 && !tags.inedible;
		},
		requirements: [SPECIFIC('honey'), TAG('meat', COMPARE('>', 1.5)), NOT(TAG('inedible'))],
		priority: 2,
		foodtype: 'meat',
		health: healing_medlarge,
		hunger: calories_huge,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 2,
		tags: ['honeyed'],
		mode: 'together',
	},
	dragonpie_dst: {
		name: 'Dragonpie',
		test: (cooker, names, tags) => {
			return (names.dragonfruit || names.dragonfruit_cooked) && !tags.meat;
		},
		requirements: [NAME('dragonfruit'), NOT(TAG('meat'))],
		priority: 1,
		foodtype: 'veggie',
		health: healing_large,
		hunger: calories_huge,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 2,
		mode: 'together',
	},
	kabobs_dst: {
		name: 'Kabobs',
		test: (cooker, names, tags) => {
			return (
				tags.meat &&
				names.twigs &&
				(!tags.monster || tags.monster <= 1) &&
				tags.inedible &&
				tags.inedible <= 1
			);
		},
		requirements: [
			TAG('meat'),
			SPECIFIC('twigs'),
			OR(NOT(TAG('monster')), TAG('monster', COMPARE('<=', 1))),
			TAG('inedible'),
			TAG('inedible', COMPARE('<=', 1)),
		],
		priority: 5,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 2,
		mode: 'together',
	},
	mandrakesoup_dst: {
		name: 'Mandrake Soup',
		test: (cooker, names, _tags) => {
			return names.mandrake;
		},
		requirements: [SPECIFIC('mandrake')],
		priority: 10,
		foodtype: 'veggie',
		health: healing_superhuge,
		hunger: calories_superhuge,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 3,
		mode: 'together',
	},
	baconeggs_dst: {
		name: 'Bacon and Eggs',
		test: (cooker, names, tags) => {
			return tags.egg && tags.egg > 1 && tags.meat && tags.meat > 1 && !tags.veggie;
		},
		requirements: [
			TAG('egg', COMPARE('>', 1)),
			TAG('meat', COMPARE('>', 1)),
			NOT(TAG('veggie')),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_huge,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	meatballs_dst: {
		name: 'Meatballs',
		test: (cooker, names, tags) => {
			return tags.meat && !tags.inedible;
		},
		requirements: [TAG('meat'), NOT(TAG('inedible'))],
		priority: -1,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_small * 5,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.75,
		mode: 'together',
	},
	bonestew_dst: {
		name: 'Meaty Stew',
		test: (cooker, names, tags) => {
			return tags.meat && tags.meat >= 3 && !tags.inedible;
		},
		requirements: [TAG('meat', COMPARE('>=', 3)), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'meat',
		health: healing_small * 4,
		hunger: calories_large * 4,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.75,
		mode: 'together',
	},
	perogies_dst: {
		name: 'Pierogi',
		test: (cooker, names, tags) => {
			return tags.egg && tags.meat && tags.veggie && tags.veggie >= 0.5 && !tags.inedible;
		},
		requirements: [
			TAG('egg'),
			TAG('meat'),
			TAG('veggie', COMPARE('>=', 0.5)),
			NOT(TAG('inedible')),
		],
		priority: 5,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 1,
		mode: 'together',
	},
	turkeydinner_dst: {
		name: 'Turkey Dinner',
		test: (cooker, names, tags) => {
			return (
				names.drumstick &&
				names.drumstick > 1 &&
				tags.meat &&
				tags.meat > 1 &&
				((tags.veggie && tags.veggie >= 0.5) || tags.fruit)
			);
		},
		requirements: [
			SPECIFIC('drumstick', COMPARE('>', 1)),
			TAG('meat', COMPARE('>', 1)),
			OR(TAG('veggie', COMPARE('>=', 0.5)), TAG('fruit')),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_huge,
		perish: perish_fast,
		sanity: sanity_tiny,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 3,
		mode: 'together',
	},
	ratatouille_dst: {
		name: 'Ratatouille',
		test: (cooker, names, tags) => {
			return !tags.meat && tags.veggie && tags.veggie >= 0.5 && !tags.inedible;
		},
		requirements: [NOT(TAG('meat')), TAG('veggie', COMPARE('>=', 0.5)), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 1,
		mode: 'together',
	},
	jammypreserves_dst: {
		name: 'Fist Full of Jam',
		test: (cooker, names, tags) => {
			return tags.fruit && !tags.meat && !tags.veggie && !tags.inedible;
		},
		requirements: [TAG('fruit'), NOT(TAG('meat')), NOT(TAG('veggie')), NOT(TAG('inedible'))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small * 3,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	fruitmedley_dst: {
		name: 'Fruit Medley',
		test: (cooker, names, tags) => {
			return tags.fruit && tags.fruit >= 3 && !tags.meat && !tags.veggie;
		},
		requirements: [TAG('fruit', COMPARE('>=', 3)), NOT(TAG('meat')), NOT(TAG('veggie'))],
		priority: 0,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_med,
		perish: perish_fast,
		sanity: sanity_tiny,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 0.5,
		mode: 'together',
	},
	fishtacos_dst: {
		name: 'Fish Tacos',
		test: (cooker, names, tags) => {
			return (
				tags.fish &&
				(names.corn ||
					names.corn_cooked ||
					names.oceanfish_small_5_inv ||
					names.oceanfish_medium_5_inv)
			);
		},
		requirements: [
			TAG('fish'),
			OR(NAME('corn'), OR(NAME('oceanfish_small_5_inv'), NAME('oceanfish_medium_5_inv'))),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		tags: ['monstermeat'],
		mode: 'together',
	},
	waffles_dst: {
		name: 'Waffles',
		test: (cooker, names, tags) => {
			return (
				names.butter &&
				(names.berries ||
					names.berries_cooked ||
					names.berries_juicy ||
					names.berries_juicy_cooked) &&
				tags.egg
			);
		},
		requirements: [SPECIFIC('butter'), OR(NAME('berries'), NAME('berries_juicy')), TAG('egg')],
		priority: 10,
		foodtype: 'veggie',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	monsterlasagna_dst: {
		name: 'Monster Lasagna',
		monster: true,
		test: (cooker, names, tags) => {
			return tags.monster && tags.monster >= 2 && !tags.inedible;
		},
		requirements: [TAG('monster', COMPARE('>=', 2)), NOT(TAG('inedible'))],
		priority: 10,
		foodtype: 'meat',
		health: -healing_med,
		hunger: calories_large,
		perish: perish_fast,
		sanity: -sanity_medlarge,
		cooktime: 0.5,
		mode: 'together',
	},
	powcake_dst: {
		name: 'Powdercake',
		test: (cooker, names, _tags) => {
			return (
				names.twigs &&
				names.honey &&
				(names.corn ||
					names.corn_cooked ||
					names.oceanfish_small_5_inv ||
					names.oceanfish_medium_5_inv)
			);
		},
		requirements: [
			SPECIFIC('twigs'),
			SPECIFIC('honey'),
			OR(NAME('corn'), OR(NAME('oceanfish_small_5_inv'), NAME('oceanfish_medium_5_inv'))),
		],
		priority: 10,
		foodtype: 'veggie',
		health: -healing_small,
		hunger: 0,
		perish: 9000000,
		sanity: 0,
		cooktime: 0.5,
		tags: ['honeyed'],
		mode: 'together',
	},
	unagi_dst: {
		name: 'Unagi',
		test: (cooker, names, _tags) => {
			return (
				(names.cutlichen || names.kelp || names.kelp_cooked || names.kelp_dried) &&
				(names.eel || names.eel_cooked || names.pondeel)
			);
		},
		requirements: [OR(NAME('cutlichen'), ANY_FORM('kelp')), OR(NAME('eel'), NAME('pondeel'))],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	wetgoop_dst: {
		name: 'Wet Goop',
		test: (_cooker, _names, _tags) => {
			return true;
		},
		requirements: [],
		trash: true,
		priority: -10,
		health: 0,
		hunger: 0,
		perish: perish_fast,
		sanity: 0,
		cooktime: 0.25,
		mode: 'together',
	},
	flowersalad_dst: {
		name: 'Flower Salad',
		test: (cooker, names, tags) => {
			return (
				names.cactusflower &&
				tags.veggie &&
				tags.veggie >= 2 &&
				!tags.meat &&
				!tags.inedible &&
				!tags.egg &&
				!tags.sweetener &&
				!tags.fruit
			);
		},
		requirements: [
			SPECIFIC('cactusflower'),
			TAG('veggie', COMPARE('>=', 2)),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
			NOT(TAG('sweetener')),
			NOT(TAG('fruit')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_large,
		hunger: calories_small,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	icecream_dst: {
		name: 'Ice Cream',
		test: (cooker, names, tags) => {
			return (
				tags.frozen &&
				tags.dairy &&
				tags.sweetener &&
				!tags.meat &&
				!tags.veggie &&
				!tags.inedible &&
				!tags.egg
			);
		},
		requirements: [
			TAG('frozen'),
			TAG('dairy'),
			TAG('sweetener'),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
		],
		priority: 10,
		foodtype: 'goodies',
		health: 0,
		hunger: calories_med,
		perish: perish_superfast,
		sanity: sanity_huge,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 0.5,
		mode: 'together',
	},
	watermelonicle_dst: {
		name: 'Melonsicle',
		test: (cooker, names, tags) => {
			return (
				names.watermelon &&
				tags.frozen &&
				names.twigs &&
				!tags.meat &&
				!tags.veggie &&
				!tags.egg
			);
		},
		requirements: [
			SPECIFIC('watermelon'),
			TAG('frozen'),
			SPECIFIC('twigs'),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('egg')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_small,
		perish: perish_superfast,
		sanity: sanity_medlarge,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'together',
	},
	trailmix_dst: {
		name: 'Trail Mix',
		test: (cooker, names, tags) => {
			return (
				(names.acorn || names.acorn_cooked) &&
				tags.seed &&
				tags.seed >= 1 &&
				(names.berries ||
					names.berries_cooked ||
					names.berries_juicy ||
					names.berries_juicy_cooked) &&
				tags.fruit &&
				tags.fruit >= 1 &&
				!tags.meat &&
				!tags.veggie &&
				!tags.egg &&
				!tags.dairy
			);
		},
		requirements: [
			NAME('acorn'),
			TAG('seed', COMPARE('>=', 1)),
			OR(NAME('berries'), NAME('berries_juicy')),
			TAG('fruit', COMPARE('>=', 1)),
			NOT(TAG('meat')),
			NOT(TAG('veggie')),
			NOT(TAG('egg')),
			NOT(TAG('dairy')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_medlarge,
		hunger: calories_small,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	hotchili_dst: {
		name: 'Spicy Chili',
		test: (cooker, names, tags) => {
			return tags.meat && tags.veggie && tags.meat >= 1.5 && tags.veggie >= 1.5;
		},
		requirements: [TAG('meat', COMPARE('>=', 1.5)), TAG('veggie', COMPARE('>=', 1.5))],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: 0,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 0.5,
		mode: 'together',
	},

	guacamole_dst: {
		name: 'Guacamole',
		test: (cooker, names, tags) => {
			return names.mole && (names.rock_avocado_fruit_ripe || names.cactusmeat) && !tags.fruit;
		},
		requirements: [
			SPECIFIC('mole'),
			OR(SPECIFIC('rock_avocado_fruit_ripe'), SPECIFIC('cactusmeat')),
			NOT(TAG('fruit')),
		],
		priority: 10,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: 0,
		cooktime: 0.5,
		mode: 'together',
	},
	bananapop_dst: {
		name: 'Banana Pop',
		test: (cooker, names, tags) => {
			return (
				(names.cave_banana || names.cave_banana_cooked) &&
				tags.frozen &&
				names.twigs &&
				!tags.meat &&
				!tags.fish
			);
		},
		requirements: [
			NAME('cave_banana'),
			TAG('frozen'),
			SPECIFIC('twigs'),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
		],
		priority: 20,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_small,
		perish: perish_superfast,
		sanity: sanity_large,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'together',
	},
	californiaroll_dst: {
		name: 'California Roll',
		test: (cooker, names, tags) => {
			return (
				(names.kelp || 0) + (names.kelp_cooked || 0) + (names.kelp_dried || 0) === 2 &&
				tags.fish &&
				tags.fish >= 1
			);
		},
		requirements: [ANY_FORM('kelp', COMPARE('=', 2)), TAG('fish', COMPARE('>=', 1))],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 0.5,
		mode: 'together',
	},
	ceviche_dst: {
		name: 'Ceviche',
		test: (cooker, names, tags) => {
			return tags.fish && tags.fish >= 2 && tags.frozen && !tags.inedible && !tags.egg;
		},
		requirements: [
			TAG('fish', COMPARE('>=', 2)),
			TAG('frozen'),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
		],
		priority: 20,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_tiny,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_average,
		cooktime: 0.5,
		mode: 'together',
	},
	lobsterbisque_dst: {
		name: 'Wobster Bisque',
		test: (cooker, names, tags) => {
			return names.wobster && tags.frozen;
		},
		requirements: [SPECIFIC('wobster'), TAG('frozen')],
		priority: 30,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 0.5,
		mode: 'together',
	},
	lobsterdinner_dst: {
		name: 'Wobster Dinner',
		test: (cooker, names, tags) => {
			return (
				names.wobster &&
				names.butter &&
				tags.meat &&
				tags.meat >= 1 &&
				tags.fish &&
				tags.fish >= 1 &&
				!tags.frozen
			);
		},
		requirements: [
			SPECIFIC('wobster'),
			SPECIFIC('butter'),
			TAG('meat', COMPARE('>=', 1)),
			TAG('fish', COMPARE('>=', 1)),
			NOT(TAG('frozen')),
		],
		priority: 25,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_huge,
		cooktime: 1,
		mode: 'together',
	},
	seafoodgumbo_dst: {
		name: 'Seafood Gumbo',
		test: (cooker, names, tags) => {
			return tags.fish && tags.fish > 2;
		},
		requirements: [TAG('fish', COMPARE('>', 2))],
		priority: 10,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_medlarge,
		cooktime: 1,
		mode: 'together',
	},
	surfnturf_dst: {
		name: "Surf 'n' Turf",
		test: (cooker, names, tags) => {
			return tags.meat && tags.meat >= 2.5 && tags.fish && tags.fish >= 1.5 && !tags.frozen;
		},
		requirements: [
			TAG('meat', COMPARE('>=', 2.5)),
			TAG('fish', COMPARE('>=', 1.5)),
			NOT(TAG('frozen')),
		],
		priority: 30,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_large,
		cooktime: 1,
		mode: 'together',
	},

	//--------------------------------------------------------------------------------\\
	//	                 DON'T STARVE TOGETHER EXCLUSIVE RECIPES                      \\
	//--------------------------------------------------------------------------------\\

	//KEEP IN MIND THAT PORTED INGREDIENTS FROM DS + DLCs ARE TO HAVE _dst ADDED TO THE END TO ENSURE THAT THE PROPER INGREDIENT DATA IS BEING USED

	jellybean: {
		name: 'Jellybeans',
		test: (cooker, names, tags) => {
			return names.royal_jelly && !tags.inedible && !tags.monster;
		},
		requirements: [SPECIFIC('royal_jelly'), NOT(TAG('inedible')), NOT(TAG('monster'))],
		priority: 12,
		foodtype: 'goodies',
		health: 2,
		hunger: 0,
		sanity: sanity_tiny,
		cooktime: 2.5,
		noteKey: 'noteProducesAndHealsOverMinutes',
		noteParams: { count: 3, health: 120, minutes: 2 },
		mode: 'together',
	},
	vegstinger: {
		name: 'Vegetable Stinger',
		test: (cooker, names, tags) => {
			return (
				(names.asparagus ||
					names.asparagus_cooked ||
					names.tomato ||
					names.tomato_cooked) &&
				tags.veggie &&
				tags.veggie > 2 &&
				tags.frozen &&
				!tags.meat &&
				!tags.inedible &&
				!tags.egg
			);
		},
		requirements: [
			OR(NAME('asparagus'), NAME('tomato')),
			TAG('veggie', COMPARE('>', 2)),
			TAG('frozen'),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
		],
		priority: 15,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		perish: perish_slow,
		sanity: sanity_large,
		cooktime: 0.5,
		mode: 'together',
	},
	asparagussoup_dst: {
		name: 'Asparagus Soup',
		test: (cooker, names, tags) => {
			return (
				(names.asparagus || names.asparagus_cooked) &&
				tags.veggie &&
				tags.veggie > 2 &&
				!tags.meat &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('asparagus'),
			TAG('veggie', COMPARE('>', 2)),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_medsmall,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	pepperpopper: {
		name: 'Stuffed Pepper Poppers',
		test: (cooker, names, tags) => {
			return (
				(names.pepper || names.pepper_cooked) &&
				tags.meat &&
				tags.meat <= 1.5 &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('pepper'),
			TAG('meat'),
			TAG('meat', COMPARE('<=', 1.5)),
			NOT(TAG('inedible')),
		],
		priority: 20,
		foodtype: 'meat',
		health: healing_medlarge,
		hunger: calories_med,
		perish: perish_slow,
		sanity: -sanity_tiny,
		cooktime: 2,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		mode: 'together',
	},
	mashedpotatoes: {
		name: 'Creamy Potato Purée',
		test: (cooker, names, tags) => {
			return (
				((names.potato && names.potato > 1) ||
					(names.potato_cooked && names.potato_cooked > 1) ||
					(names.potato && names.potato_cooked)) &&
				(names.garlic || names.garlic_cooked) &&
				!tags.meat &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('potato', COMPARE('>', 1)),
			NAME('garlic'),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
		],
		priority: 20,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_large,
		cooktime: 1,
		mode: 'together',
	},
	salsa: {
		name: 'Salsa Fresca',
		test: (cooker, names, tags) => {
			return (
				(names.tomato || names.tomato_cooked) &&
				(names.onion || names.onion_cooked) &&
				!tags.meat &&
				!tags.egg &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('tomato'),
			NAME('onion'),
			NOT(TAG('meat')),
			NOT(TAG('egg')),
			NOT(TAG('inedible')),
		],
		priority: 20,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		perish: perish_slow,
		sanity: sanity_large,
		cooktime: 0.5,
		mode: 'together',
	},
	potatotornado: {
		name: 'Fancy Spiralled Tubers',
		test: (cooker, names, tags) => {
			return (
				(names.potato || names.potato_cooked) &&
				names.twigs &&
				(!tags.monster || tags.monster <= 1) &&
				!tags.meat &&
				tags.inedible &&
				tags.inedible <= 2
			);
		},
		requirements: [
			NAME('potato'),
			SPECIFIC('twigs'),
			OR(NOT(TAG('monster')), TAG('monster', COMPARE('<=', 1))),
			NOT(TAG('meat')),
			TAG('inedible', COMPARE('<=', 2)),
		],
		priority: 10,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 0.75,
		mode: 'together',
	},
	barnaclepita: {
		name: 'Barnacle Pita',
		test: (cooker, names, tags) => {
			return (names.barnacle || names.barnacle_cooked) && tags.veggie && tags.veggie >= 0.5;
		},
		requirements: [NAME('barnacle'), TAG('veggie', COMPARE('>=', 0.5))],
		priority: 25,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	barnaclesushi: {
		name: 'Barnacle Nigiri',
		test: (cooker, names, tags) => {
			return (
				(names.barnacle || names.barnacle_cooked) &&
				(names.kelp || names.kelp_cooked) &&
				tags.egg &&
				tags.egg >= 1
			);
		},
		requirements: [NAME('barnacle'), NAME('kelp'), TAG('egg', COMPARE('>=', 1))],
		priority: 30,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 0.5,
		mode: 'together',
	},
	barnaclinguine: {
		name: 'Barnacle Linguine',
		test: (cooker, names, tags) => {
			return (
				(names.barnacle || 0) + (names.barnacle_cooked || 0) >= 2 &&
				tags.veggie &&
				tags.veggie >= 2
			);
		},
		requirements: [NAME('barnacle', COMPARE('>=', 2)), TAG('veggie', COMPARE('>=', 2))],
		priority: 30,
		foodtype: 'meat',
		health: healing_medlarge,
		hunger: calories_large * 2,
		perish: perish_fast,
		sanity: healing_med,
		cooktime: 2,
		mode: 'together',
	},
	barnaclestuffedfishhead: {
		name: 'Stuffed Fish Heads',
		test: (cooker, names, tags) => {
			return (names.barnacle || names.barnacle_cooked) && tags.fish && tags.fish >= 1.25;
		},
		requirements: [NAME('barnacle'), TAG('fish', COMPARE('>=', 1.25))],
		priority: 26,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large * 2,
		perish: perish_superfast,
		sanity: 0,
		cooktime: 2,
		mode: 'together',
	},
	shroomcake: {
		name: 'Mushy Cake',
		test: (cooker, names, _tags) => {
			return (
				names.moon_mushroom &&
				names.red_mushroom &&
				names.blue_mushroom &&
				names.green_mushroom
			);
		},
		requirements: [
			SPECIFIC('moon_mushroom'),
			SPECIFIC('red_mushroom'),
			SPECIFIC('blue_mushroom'),
			SPECIFIC('green_mushroom'),
		],
		priority: 30,
		foodtype: 'goodies',
		health: 0,
		hunger: calories_med,
		sanity: sanity_small,
		perish: perish_slow,
		cooktime: 1,
		mode: 'together',
	},
	sweettea: {
		name: 'Soothing Tea',
		test: (cooker, names, tags) => {
			return (
				(names.forgetmelots || names.forgetmelots_dried) &&
				tags.sweetener &&
				tags.frozen &&
				!tags.monster &&
				!tags.veggie &&
				!tags.meat &&
				!tags.fish &&
				!tags.egg &&
				!tags.fat &&
				!tags.dairy &&
				!tags.inedible
			);
		},
		requirements: [
			ANY_FORM('forgetmelots'),
			TAG('sweetener'),
			TAG('frozen'),
			NOT(TAG('monster')),
			NOT(TAG('veggie')),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
			NOT(TAG('egg')),
			NOT(TAG('fat')),
			NOT(TAG('dairy')),
			NOT(TAG('inedible')),
		],
		priority: 1,
		foodtype: 'veggie',
		health: healing_small,
		hunger: 0,
		sanity: sanity_med,
		perish: perish_superfast,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 1,
		noteKey: 'noteRestoresSanityOverMinutes',
		noteParams: { sanity: 30, minutes: 1 },
		mode: 'together',
	},
	koalefig_trunk: {
		name: 'Fig-Stuffed Trunk',
		test: (cooker, names, _tags) => {
			return (
				(names.trunk_summer || names.trunk_summer_cooked || names.trunk_winter) &&
				(names.fig || names.fig_cooked)
			);
		},
		requirements: [OR(NAME('trunk_summer'), NAME('trunk_winter')), NAME('fig')],
		priority: 40,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_superhuge,
		sanity: sanity_med,
		perish: perish_slow,
		cooktime: 2,
		mode: 'together',
	},
	figatoni: {
		name: 'Figatoni',
		test: (cooker, names, tags) => {
			return (names.fig || names.fig_cooked) && tags.veggie && tags.veggie >= 2 && !tags.meat;
		},
		requirements: [NAME('fig'), TAG('veggie', COMPARE('>=', 2)), NOT(TAG('meat'))],
		priority: 30,
		foodtype: 'veggie',
		health: healing_medlarge,
		hunger: calories_large + calories_medsmall,
		sanity: sanity_med,
		perish: perish_fast,
		cooktime: 2,
		mode: 'together',
	},
	figkabab: {
		name: 'Figkabab',
		test: (cooker, names, tags) => {
			return (
				(names.fig || names.fig_cooked) &&
				names.twigs &&
				tags.meat &&
				tags.meat >= 1 &&
				(!tags.monster || tags.monster <= 1)
			);
		},
		requirements: [
			NAME('fig'),
			SPECIFIC('twigs'),
			TAG('meat', COMPARE('>=', 1)),
			OR(NOT(TAG('monster')), TAG('monster', COMPARE('<=', 1))),
		],
		priority: 30,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		sanity: sanity_small,
		perish: perish_slow,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 1,
		mode: 'together',
	},
	frognewton: {
		name: 'Figgy Frogwich',
		test: (cooker, names, _tags) => {
			return (names.fig || names.fig_cooked) && (names.froglegs || names.froglegs_cooked);
		},
		requirements: [NAME('fig'), NAME('froglegs')],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_med,
		sanity: sanity_tiny,
		perish: perish_slow,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 1,
		mode: 'together',
	},
	frozenbananadaiquiri: {
		name: 'Frozen Banana Daiquiri',
		test: (cooker, names, tags) => {
			return (
				(names.cave_banana || names.cave_banana_cooked) &&
				tags.frozen &&
				tags.frozen >= 1 &&
				!tags.meat &&
				!tags.fish
			);
		},
		requirements: [
			NAME('cave_banana'),
			TAG('frozen', COMPARE('>=', 1)),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
		],
		priority: 2,
		foodtype: 'goodies',
		health: healing_medlarge,
		hunger: calories_medsmall,
		sanity: sanity_med,
		perish: perish_slow,
		temperature: cold_food_bonus_temp,
		temperatureduration: food_temp_long,
		cooktime: 1,
		mode: 'together',
	},
	bunnystew: {
		name: 'Bunny Stew',
		test: (cooker, names, tags) => {
			return tags.meat && tags.meat < 1 && tags.frozen && tags.frozen >= 2 && !tags.inedible;
		},
		requirements: [
			TAG('meat'),
			TAG('meat', COMPARE('<', 1)),
			TAG('frozen', COMPARE('>=', 2)),
			NOT(TAG('inedible')),
		],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		sanity: sanity_tiny,
		perish: perish_med,
		temperature: hot_food_bonus_temp,
		temperatureduration: food_temp_brief,
		cooktime: 0.5,
		mode: 'together',
	},
	bananajuice: {
		name: 'Banana Shake',
		test: (cooker, names, tags) => {
			return (
				(names.cave_banana || 0) + (names.cave_banana_cooked || 0) >= 2 &&
				!tags.meat &&
				!tags.fish &&
				!tags.monster
			);
		},
		requirements: [
			NAME('cave_banana', COMPARE('>=', 2)),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
			NOT(TAG('monster')),
		],
		priority: 1,
		foodtype: 'veggie',
		health: healing_medsmall,
		hunger: calories_med,
		sanity: sanity_large,
		perish: perish_slow,
		cooktime: 0.5,
		mode: 'together',
	},
	// A Little Drama update
	justeggs: {
		name: 'Plain Omelette',
		test: (cooker, names, tags) => {
			return tags.egg && tags.egg >= 3;
		},
		requirements: [TAG('egg', COMPARE('>=', 3))],
		priority: 0,
		foodtype: 'meat',
		health: healing_small,
		hunger: calories_small * 4,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 0.5,
		mode: 'together',
	},
	veggieomlet: {
		name: 'Breakfast Skillet',
		test: (cooker, names, tags) => {
			return (
				tags.egg &&
				tags.egg >= 1 &&
				tags.veggie &&
				tags.veggie >= 1 &&
				!tags.meat &&
				!tags.dairy
			);
		},
		requirements: [
			TAG('egg', COMPARE('>=', 1)),
			TAG('veggie', COMPARE('>=', 1)),
			NOT(TAG('meat')),
			NOT(TAG('dairy')),
		],
		priority: 1,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 1,
		mode: 'together',
	},
	talleggs: {
		name: 'Tall Scotch Eggs',
		test: (cooker, names, tags) => {
			return names.tallbirdegg && tags.veggie && tags.veggie >= 1;
		},
		requirements: [SPECIFIC('tallbirdegg'), TAG('veggie', COMPARE('>=', 1))],
		priority: 10,
		foodtype: 'meat',
		health: healing_huge,
		hunger: calories_superhuge,
		perish: perish_slow,
		sanity: sanity_tiny,
		cooktime: 2,
		noteKey: 'noteRequiresUncookedTallbirdEgg',
		mode: 'together',
	},
	// food for Beefalo
	beefalofeed: {
		name: 'Steamed Twigs',
		test: (cooker, names, tags) => {
			return (
				tags.inedible &&
				!tags.monster &&
				!tags.meat &&
				!tags.fish &&
				!tags.egg &&
				!tags.fat &&
				!tags.dairy &&
				!tags.magic
			);
		},
		requirements: [
			TAG('inedible'),
			NOT(TAG('monster')),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
			NOT(TAG('egg')),
			NOT(TAG('fat')),
			NOT(TAG('dairy')),
			NOT(TAG('magic')),
		],
		priority: -5,
		foodtype: 'roughage',
		// secondaryfoodtype: 'wood',
		health: healing_medlarge / 2,
		hunger: calories_morehuge,
		perish: perish_preserved,
		sanity: 0,
		cooktime: 0.5,
		noteKey: 'notePlayerCannotEatBeefaloOnly',
		mode: 'together',
	},
	beefalotreat: {
		name: 'Beefalo Treats',
		test: (cooker, names, tags) => {
			return (
				tags.inedible &&
				tags.seed &&
				(names.forgetmelots || names.forgetmelots_dried) &&
				!tags.monster &&
				!tags.meat &&
				!tags.fish &&
				!tags.egg &&
				!tags.fat &&
				!tags.dairy &&
				!tags.magic
			);
		},
		requirements: [
			TAG('inedible'),
			TAG('seed'),
			ANY_FORM('forgetmelots'),
			NOT(TAG('monster')),
			NOT(TAG('meat')),
			NOT(TAG('fish')),
			NOT(TAG('egg')),
			NOT(TAG('fat')),
			NOT(TAG('dairy')),
			NOT(TAG('magic')),
		],
		priority: -4,
		foodtype: 'roughage',
		health: healing_morehuge,
		hunger: calories_med,
		perish: perish_preserved,
		sanity: 0,
		cooktime: 2,
		noteKey: 'notePlayerCannotEatBeefaloOnly',
		mode: 'together',
	},
	leafloaf: {
		name: 'Leafy Meatloaf',
		test: (cooker, names, _tags) => {
			return (names.plantmeat || 0) + (names.plantmeat_cooked || 0) >= 2;
		},
		requirements: [NAME('plantmeat', COMPARE('>=', 2))],
		priority: 25,
		foodtype: 'meat',
		health: healing_medsmall,
		hunger: calories_large,
		perish: perish_preserved,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},
	leafymeatburger: {
		name: 'Veggie Burger',
		test: (cooker, names, tags) => {
			return (
				(names.plantmeat || names.plantmeat_cooked) &&
				(names.onion || names.onion_cooked) &&
				tags.veggie &&
				tags.veggie >= 2
			);
		},
		requirements: [NAME('plantmeat'), NAME('onion'), TAG('veggie', COMPARE('>=', 2))],
		priority: 26,
		foodtype: 'meat',
		health: healing_medlarge,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_large,
		cooktime: 2,
		mode: 'together',
	},
	leafymeatsouffle: {
		name: 'Jelly Salad',
		test: (cooker, names, tags) => {
			return (
				(names.plantmeat || 0) + (names.plantmeat_cooked || 0) >= 2 &&
				tags.sweetener &&
				tags.sweetener >= 2
			);
		},
		requirements: [NAME('plantmeat', COMPARE('>=', 2)), TAG('sweetener', COMPARE('>=', 2))],
		priority: 50,
		foodtype: 'meat',
		health: 0,
		hunger: calories_large,
		perish: perish_fast,
		sanity: sanity_huge,
		cooktime: 2,
		mode: 'together',
	},
	meatysalad: {
		name: 'Beefy Greens',
		test: (cooker, names, tags) => {
			return (names.plantmeat || names.plantmeat_cooked) && tags.veggie && tags.veggie >= 3;
		},
		requirements: [NAME('plantmeat'), TAG('veggie', COMPARE('>=', 3))],
		priority: 25,
		foodtype: 'meat',
		health: healing_large,
		hunger: calories_large * 2,
		perish: perish_fast,
		sanity: sanity_tiny,
		cooktime: 2,
		mode: 'together',
	},

	// preparednonfoods – not dishes, but made in crock pot
	batnosehat: {
		name: 'Milkmade Hat',
		test: (cooker, names, tags) => {
			return names.batnose && names.kelp && tags.dairy && tags.dairy >= 1;
		},
		requirements: [SPECIFIC('batnose'), SPECIFIC('kelp'), TAG('dairy', COMPARE('>=', 1))],
		priority: 55,
		health: 0,
		hunger: 187.5,
		sanity: -5.32,
		perish: perish_slow,
		cooktime: 2,
		note: 'While worn, restores 3.9 Hunger every 5 seconds (187.5 in total, over 4 minutes), while reducing Sanity by 1.33 per minute (Wurt gains +1.33 sanity/min, Wigfrid refuses to wear this)',
		mode: 'together',
	},
	shroombait: {
		name: 'Stuffed Night Cap',
		test: (cooker, names, _tags) => {
			return names.moon_mushroom >= 2 && names.monstermeat;
		},
		requirements: [SPECIFIC('moon_mushroom', COMPARE('>=', 2)), SPECIFIC('monstermeat')],
		priority: 30,
		foodtype: 'meat',
		health: -healing_med,
		hunger: calories_medsmall,
		sanity: -sanity_med,
		perish: perish_slow,
		cooktime: 1,
		noteKey: 'notePutsPlayerToSleep',
		mode: 'together',
	},
	dustmeringue: {
		name: 'Amberosia',
		test: (cooker, names, _tags) => {
			return names.refined_dust;
		},
		requirements: [NAME('refined_dust')],
		priority: 100,
		health: 0,
		hunger: 0,
		cooktime: 2,
		noteKey: 'noteDustMothsOnly',
		mode: 'together',
	},

	//--------------------------------------------------------------------------------\\
	//	                 DON'T STARVE TOGETHER WARLY RECIPES                          \\
	//--------------------------------------------------------------------------------\\

	nightmarepie: {
		name: 'Grim Galette',
		test: (cooker, names, _tags) => {
			return (
				names.nightmarefuel &&
				names.nightmarefuel === 2 &&
				(names.potato || names.potato_cooked) &&
				(names.onion || names.onion_cooked)
			);
		},
		requirements: [NAME('nightmarefuel', COMPARE('=', 2)), NAME('potato'), NAME('onion')],
		priority: 30,
		foodtype: 'veggie',
		health: healing_tiny,
		hunger: calories_med,
		perish: perish_med,
		sanity: sanity_tiny,
		cooktime: 2,
		note: "The player's health and sanity percentage values are swapped",
		mode: 'warlydst',
	},
	voltgoatjelly: {
		name: 'Volt Goat Chaud Froid',
		test: (cooker, names, tags) => {
			return names.lightninggoathorn && tags.sweetener && tags.sweetener >= 2 && !tags.meat;
		},
		requirements: [
			NAME('lightninggoathorn'),
			TAG('sweetener', COMPARE('>=', 2)),
			NOT(TAG('meat')),
		],
		priority: 30,
		foodtype: 'goodies',
		health: healing_small,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_small,
		cooktime: 2,
		note: "Gain the electrical damage modifier. Deal 1.5x more damage to non-wet mobs; deal 2.5x more damage to wet mobs. Doesn't apply to existing electrical weapons.",
		mode: 'warlydst',
	},
	glowberrymousse: {
		name: 'Glow Berry Mousse',
		test: (cooker, names, tags) => {
			return (
				(names.wormlight || (names.wormlight_lesser && names.wormlight_lesser >= 2)) &&
				tags.fruit &&
				tags.fruit >= 2 &&
				!tags.meat &&
				!tags.inedible
			);
		},
		requirements: [
			OR(SPECIFIC('wormlight'), SPECIFIC('wormlight_lesser', COMPARE('>=', 2))),
			TAG('fruit', COMPARE('>=', 2)),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
		],
		priority: 30,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_large,
		perish: perish_fastish,
		sanity: sanity_small,
		cooktime: 1,
		note: 'Gives those that eat this 16 minutes of light that fades in a similar fashion after eating a glowberry',
		mode: 'warlydst',
	},
	frogfishbowl: {
		name: 'Fish Cordon Bleu',
		test: (cooker, names, tags) => {
			return (
				(names.froglegs || 0) + (names.froglegs_cooked || 0) >= 2 &&
				tags.fish &&
				tags.fish >= 1 &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('froglegs', COMPARE('>=', 2)),
			TAG('fish', COMPARE('>=', 1)),
			NOT(TAG('inedible')),
		],
		priority: 30,
		foodtype: 'meat',
		health: healing_med,
		hunger: calories_large,
		sanity: -sanity_small,
		perish: perish_fastish,
		cooktime: 2,
		note: "Sets the player's wetness to 0 and grants the player wetness immunity for 5 minutes",
		mode: 'warlydst',
	},
	dragonchilisalad: {
		name: 'Hot Dragon Chili Salad',
		test: (cooker, names, tags) => {
			return (
				(names.dragonfruit || names.dragonfruit_cooked) &&
				(names.pepper || names.pepper_cooked) &&
				!tags.meat &&
				!tags.inedible &&
				!tags.egg
			);
		},
		requirements: [
			NAME('dragonfruit'),
			NAME('pepper'),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
			NOT(TAG('egg')),
		],
		priority: 30,
		foodtype: 'veggie',
		health: -healing_small,
		hunger: calories_med,
		sanity: sanity_small,
		temperature: hot_food_bonus_temp,
		temperatureduration: buff_food_temp_duration,
		perish: perish_slow,
		cooktime: 0.75,
		mode: 'warlydst',
	},
	gazpacho: {
		name: 'Asparagazpacho',
		test: (cooker, names, tags) => {
			return (
				(names.asparagus || 0) + (names.asparagus_cooked || 0) >= 2 &&
				tags.frozen &&
				tags.frozen >= 2
			);
		},
		requirements: [NAME('asparagus', COMPARE('>=', 2)), TAG('frozen', COMPARE('>=', 2))],
		priority: 30,
		foodtype: 'veggie',
		health: healing_small,
		hunger: calories_med,
		sanity: sanity_small,
		temperature: cold_food_bonus_temp,
		temperatureduration: buff_food_temp_duration,
		perish: perish_slow,
		cooktime: 0.5,
		mode: 'warlydst',
	},
	potatosouffle: {
		name: 'Puffed Potato Souffle',
		test: (cooker, names, tags) => {
			return (
				((names.potato && names.potato >= 2) ||
					(names.potato_cooked && names.potato_cooked >= 2) ||
					(names.potato && names.potato_cooked)) &&
				tags.egg &&
				!tags.meat &&
				!tags.inedible
			);
		},
		requirements: [
			NAME('potato', COMPARE('>=', 2)),
			TAG('egg'),
			NOT(TAG('meat')),
			NOT(TAG('inedible')),
		],
		priority: 30,
		foodtype: 'veggie',
		health: healing_med,
		hunger: calories_large,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'warlydst',
	},
	monstertartare_dst: {
		name: 'Monster Tartare',
		test: (cooker, names, tags) => {
			return tags.monster && tags.monster >= 2 && !tags.inedible;
		},
		requirements: [TAG('monster', COMPARE('>=', 2)), NOT(TAG('inedible'))],
		priority: 30,
		foodtype: 'meat',
		health: -healing_med,
		hunger: calories_small * 5,
		perish: perish_med,
		sanity: -sanity_medlarge,
		cooktime: 0.5,
		mode: 'warlydst',
	},
	freshfruitcrepes_dst: {
		name: 'Fresh Fruit Crepes',
		test: (cooker, names, tags) => {
			return tags.fruit && tags.fruit >= 1.5 && names.butter && names.honey;
		},
		requirements: [TAG('fruit', COMPARE('>=', 1.5)), SPECIFIC('butter'), SPECIFIC('honey')],
		priority: 30,
		foodtype: 'veggie',
		health: healing_huge,
		hunger: calories_superhuge,
		perish: perish_med,
		sanity: sanity_med,
		cooktime: 2,
		mode: 'warlydst',
	},
	bonesoup: {
		name: 'Bone Bouillon',
		test: (cooker, names, tags) => {
			return (
				names.boneshard &&
				names.boneshard === 2 &&
				(names.onion || names.onion_cooked) &&
				tags.inedible &&
				tags.inedible < 3
			);
		},
		requirements: [
			NAME('boneshard', COMPARE('=', 2)),
			NAME('onion'),
			TAG('inedible', COMPARE('<', 3)),
		],
		priority: 30,
		foodtype: 'meat',
		health: healing_medsmall * 4,
		hunger: calories_large * 4,
		sanity: sanity_tiny,
		perish: perish_med,
		cooktime: 2,
		mode: 'warlydst',
	},
	moqueca: {
		name: 'Moqueca',
		test: (cooker, names, tags) => {
			return (
				tags.fish &&
				(names.onion || names.onion_cooked) &&
				(names.tomato || names.tomato_cooked) &&
				!tags.inedible
			);
		},
		requirements: [TAG('fish'), NAME('onion'), NAME('tomato'), NOT(TAG('inedible'))],
		priority: 30,
		foodtype: 'meat',
		health: healing_med * 3,
		hunger: calories_large * 3,
		perish: perish_fastish,
		sanity: sanity_large,
		cooktime: 2,
		mode: 'warlydst',
	},
};

const items: Record<string, Recipe> = {};
for (const [key, definition] of Object.entries(definitions)) {
	const recipe: Recipe = {
		...definition,
		name: definition.name || key,
		match: 0,
		id: key,
		key,
		lowerName: (definition.name || key).toLowerCase(),
		weight: definition.weight || 1,
		priority: definition.priority || 0,
		img: `img/${definition.name.replace(/ /g, '_').replace(/'/g, '').toLowerCase()}.png`,
		mode: definition.mode || 'vanilla',
		modeMask: 0,
		charMask: 0,
		baseNote: definition.note || '',
		preparationType: 'recipe',
	};
	applyModeMetadata(recipe, modes);
	items[key] = recipe;
}
export const recipes = initializeCollection(items);

const temperatureNote = ({ temperature, temperatureduration }: Food | Recipe) =>
	temperature && temperatureduration !== undefined
		? t('noteProvidesHeatFor', {
				heat: temperature,
				duration: formatDuration('sec', temperatureduration),
			})
		: '';

export const updateRecipeText = ({ link = true }: { link?: boolean } = {}) => {
	for (let i = 0; i < recipes.length; i++) {
		const recipe = recipes[i];

		if (recipe.requirements) {
			if (link && recipe.mode) {
				recipe.modeNode = makeLinkable(
					`[tag:${recipe.mode}|img/${modes[recipe.mode].img}]`,
				);
			}

			const requiresText = recipe.requirements.join('; ');
			recipe.requires = link ? makeLinkable(requiresText) : requiresText;
		}

		const notes = [];
		if (recipe.noteKey || recipe.baseNote) {
			notes.push(resolveNote(recipe.noteKey, recipe.noteParams, recipe.baseNote));
		}
		const heat = temperatureNote(recipe);
		if (heat) {
			notes.push(heat);
		}
		if (recipe.temperaturebump) {
			notes.push(t('noteHeatWhenConsumed', { heat: recipe.temperaturebump }));
		}
		recipe.note = notes.join('; ');
	}
};

updateRecipeText({ link: false });

/// Food-related code that needs to run after the recipes object is fully set up

const reduceRecipeButton = (a: string, b: Recipe) => {
	return `${a}[recipe:${b.name}|${b.img}]`;
};

/**
 * Build a clickable tag chip for the food info column.
 *
 * The link payload (`tag:KEY`) is the English search prefix and must not
 * be translated — it is parsed by the search input. The visible text is
 * resolved through {@link tagLabel} so locale changes can rename it
 * without touching the data files.
 *
 * @param {string} tag - Internal tag identifier (e.g. 'meat').
 * @param {string} [name] - Optional fallback display name if the tag has
 *   no localized label registered.
 */
const taggify = (tag: string, name?: string) => {
	return `[tag:${tag}|${tagLabel(tag, name)}]`;
};

/** Tags in display order, with fallback labels where the identifier reads poorly. */
const foodTags: [tag: keyof Food & string, label?: string][] = [
	['fruit'],
	['veggie', 'vegetable'],
	['meat'],
	['egg'],
	['fish'],
	['magic'],
	['decoration'],
	['inedible'],
	['monster', 'monster food'],
	['sweetener'],
	['fat'],
	['dairy'],
	['jellyfish'],
	['antihistamine'],
	['filter'],
	['bug'],
	['bone'],
];
const buildFoodTagsInfo = (f: Food) => {
	const info = [];
	for (const [tag, label] of foodTags) {
		const amount = Number(f[tag] || 0);
		if (amount) {
			info.push(taggify(tag, label) + (amount === 1 ? '' : `\xd7${formatNumber(amount)}`));
		}
	}
	f.comment && info.push(f.comment);
	f.roughage && info.push(taggify('roughage'));
	return info;
};
/**
 * Matches foods to recipes and rebuilds their localized details. In a browser the details
 * become linked nodes; pass `link: false` to leave them as text and link them later, and
 * `matchRecipes: false` on locale-only refreshes where food-to-recipe matches are unchanged.
 */
export const updateFoodRecipes = (
	includedRecipes: Recipe[] | RecipeCollection,
	{ link = true, matchRecipes = true }: { link?: boolean; matchRecipes?: boolean } = {},
) => {
	for (let i = 0; i < food.length; i++) {
		const f = food[i];
		if (link && f.mode) {
			f.modeNode = makeLinkable(`[tag:${f.mode}|img/${modes[f.mode].img}]`);
		}

		const info = buildFoodTagsInfo(f);
		f.cooked && f.raw && info.push(`${t('foodInfoFrom')} [*${f.raw.name}|${f.raw.img}]`);

		if (f.cook) {
			info.push(`${t('foodInfoCook')}: [*${f.cook.name}|${f.cook.img}]`);
		}

		if (f.dry) {
			info.push(
				`${t('foodInfoDryIn', { duration: formatDuration('day', (f.drytime || 0) / total_day_time) })}: [*${f.dry.name}|${f.dry.img}]`,
			);
		}

		f.info = info.join('; ');

		if (!f.uncookable) {
			if (matchRecipes || !f.recipes) {
				f.recipes = [];
				const tags = numericTags(f);

				includedRecipes.forEach(recipe => {
					const r = recipe.requirements;
					let qualifies = false;
					let idx = r.length;

					while (idx--) {
						if (r[idx].test(null, f.nameObject, tags)) {
							if (!r[idx].cancel && !qualifies) {
								qualifies = true;
							}
						} else {
							if (r[idx].cancel) {
								return;
							}
						}
					}

					if (qualifies) {
						f.recipes!.push(recipe);
					}
				});
			}

			if (f.recipes.length > 0) {
				f.ingredient = true;
				f.info += f.recipes.reduce(
					reduceRecipeButton,
					`[|][ingredient:${f.name}|${t('foodInfoRecipes')}] `,
				);
			}
		} else {
			f.info += `${f.info ? '[|]' : ''}${t('foodInfoCannotAdd')}`;
		}

		for (const note of [resolveNote(f.noteKey, f.noteParams, f.note), temperatureNote(f)]) {
			if (note) {
				f.info += `[|]${note}`;
			}
		}

		if (link) {
			f.info = makeLinkable(f.info);
		}
	}
};
