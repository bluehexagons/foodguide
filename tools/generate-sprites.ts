#!/usr/bin/env node
import type { SpriteManifest } from '../html/models.js';

/**
 * Sprite sheet generator for the Don't Starve food guide.
 *
 * Reads all images from html/img/, composites them into transparent WebP sheets,
 * and writes a JSON manifest mapping each image filename to its position
 * in the sprite sheet. Images are resized to a uniform 64x64 grid cell.
 *
 * Usage:
 *   node scripts/generate-sprites.js
 *
 * Output:
 *   html/img/sprites/sheet-0-<hash>.webp (sprite sheet image)
 *   html/img/sprites/sprites.json  (manifest)
 */

import sharp, { type OverlayOptions } from 'sharp';
import { createHash } from 'node:crypto';
import { readdir, mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const IMG_DIR = join(import.meta.dirname, '..', 'html', 'img');
const SPRITES_DIR = join(IMG_DIR, 'sprites');

/** Size of each cell in the sprite sheet */
const CELL_SIZE = 64;

/** Number of columns per sheet */
const COLUMNS = 20;

/**
 * Maximum number of images per sprite sheet.
 * At 20 columns x 20 rows = 400 images per 1280x1280 sheet.
 * Additional sheets are generated automatically as the icon set grows.
 */
const MAX_PER_SHEET = COLUMNS * 20;

/**
 * Files to exclude from the sprite sheet (non-icon images).
 * background.png is a tiling texture, not an icon.
 */
const EXCLUDE = new Set(['background.png']);

async function main() {
	const entries = await readdir(IMG_DIR, { withFileTypes: true });

	// Collect image files (png, webp — some .png files are actually webp)
	const imageFiles = entries
		.filter(e => {
			if (!e.isFile()) {
				return false;
			}
			if (EXCLUDE.has(e.name)) {
				return false;
			}
			const ext = extname(e.name).toLowerCase();
			return ext === '.png' || ext === '.webp' || ext === '.jpg' || ext === '.jpeg';
		})
		.map(e => e.name)
		.sort();

	if (imageFiles.length === 0) {
		console.log('No images found in', IMG_DIR);
		return;
	}

	console.log(`Found ${imageFiles.length} images to process`);

	// Ensure output directory exists
	await mkdir(SPRITES_DIR, { recursive: true });

	const manifest: SpriteManifest['images'] = {};

	const sheetRows: number[] = [];
	const sheets: string[] = [];

	// Process in sheet-sized chunks
	const totalSheets = Math.ceil(imageFiles.length / MAX_PER_SHEET);

	for (let sheetIndex = 0; sheetIndex < totalSheets; sheetIndex++) {
		const start = sheetIndex * MAX_PER_SHEET;
		const end = Math.min(start + MAX_PER_SHEET, imageFiles.length);
		const sheetFiles = imageFiles.slice(start, end);

		const rows = Math.ceil(sheetFiles.length / COLUMNS);
		const sheetWidth = COLUMNS * CELL_SIZE;
		const sheetHeight = rows * CELL_SIZE;

		console.log(
			`Sheet ${sheetIndex}: ${sheetFiles.length} images, ${COLUMNS}x${rows} grid (${sheetWidth}x${sheetHeight}px)`,
		);

		// Prepare all image buffers in parallel
		const composites: OverlayOptions[] = [];

		const results = await Promise.all(
			sheetFiles.map(async (filename, i) => {
				const filePath = join(IMG_DIR, filename);
				try {
					const { data, info } = await sharp(filePath)
						.resize(CELL_SIZE, CELL_SIZE, {
							fit: 'contain',
							background: { r: 0, g: 0, b: 0, alpha: 0 },
						})
						.ensureAlpha()
						.raw()
						.toBuffer({ resolveWithObject: true });

					const col = i % COLUMNS;
					const row = Math.floor(i / COLUMNS);

					return {
						filename,
						data,
						info,
						col,
						row,
						x: col * CELL_SIZE,
						y: row * CELL_SIZE,
					};
				} catch (err) {
					console.warn(
						`  Warning: Failed to process ${filename}: ${err instanceof Error ? err.message : String(err)}`,
					);
					return null;
				}
			}),
		);

		for (const result of results) {
			if (result === null) {
				continue;
			}

			composites.push({
				input: result.data,
				raw: {
					width: result.info.width,
					height: result.info.height,
					channels: result.info.channels,
				},
				left: result.x,
				top: result.y,
			});

			// Use img/filename as the key to match the URL paths used in the app
			manifest[`img/${result.filename}`] = {
				sheet: sheetIndex,
				col: result.col,
				row: result.row,
			};
		}

		// Create the sprite sheet
		const sheet = sharp({
			create: {
				width: sheetWidth,
				height: sheetHeight,
				channels: 4,
				background: { r: 0, g: 0, b: 0, alpha: 0 },
			},
		});

		const image = await sheet
			.composite(composites)
			.webp({ quality: 90, alphaQuality: 100, smartSubsample: true, effort: 5 })
			.toBuffer();
		const fingerprint = createHash('sha256').update(image).digest('hex').slice(0, 16);
		const filename = `sheet-${sheetIndex}-${fingerprint}.webp`;
		await writeFile(join(SPRITES_DIR, filename), image);
		sheets.push(filename);

		sheetRows.push(rows);
		console.log(`  Written: ${filename} (${image.length} bytes)`);
	}

	// Write manifest
	const manifestData: SpriteManifest = {
		cellSize: CELL_SIZE,
		columns: COLUMNS,
		// Store each sheet's row count so background positioning remains correct
		// when the icon set grows beyond one sheet.
		rows: sheetRows,
		sheets: sheets.map(filename => `img/sprites/${filename}`),
		images: manifest,
	};

	const manifestPath = join(SPRITES_DIR, 'sprites.json');
	await writeFile(manifestPath, JSON.stringify(manifestData), 'utf-8');
	for (const filename of await readdir(SPRITES_DIR)) {
		if (
			/^sheet-\d+(?:-[a-f0-9]{16}\.webp|\.png)$/.test(filename) &&
			!sheets.includes(filename)
		) {
			await unlink(join(SPRITES_DIR, filename));
		}
	}
	console.log(`  Written: ${manifestPath}`);
	console.log(`Done. ${Object.keys(manifest).length} images in ${totalSheets} sheet(s).`);
}

main().catch(err => {
	console.error('Sprite generation failed:', err);
	process.exit(1);
});
