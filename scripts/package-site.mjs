import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const project = fileURLToPath(new URL('../', import.meta.url));
const source = fileURLToPath(new URL('../html', import.meta.url));
const output = fileURLToPath(new URL('../dist', import.meta.url));
const fixedScripts = new Set(['entry-redirect.js', 'legacy-browser-warning.js', 'version.js']);

await rm(output, { force: true, recursive: true });
await cp(source, output, {
	recursive: true,
	filter: path => {
		const name = relative(source, path);
		return (
			!name.startsWith('.') &&
			name !== 'style' &&
			(!/\.(?:js|ts|map)$/.test(name) || fixedScripts.has(name))
		);
	},
});

const { metafile } = await build({
	absWorkingDir: project,
	entryPoints: ['html/foodguide.js', 'html/offline.js', 'html/style/main.css'],
	bundle: true,
	format: 'esm',
	splitting: true,
	target: 'es2022',
	charset: 'utf8',
	minify: true,
	external: ['../img/*'],
	outdir: 'dist/_immutable',
	entryNames: '[name]-[hash]',
	chunkNames: 'chunk-[hash]',
	metafile: true,
});

const entries = new Map(
	Object.entries(metafile.outputs)
		.filter(([, artifact]) => artifact.entryPoint)
		.map(([path, artifact]) => [
			artifact.entryPoint.slice('html/'.length),
			path.slice('dist/'.length),
		]),
);
const preloadTags = [];
const foodguideBundle = Object.entries(metafile.outputs).find(
	([, artifact]) => artifact.entryPoint === 'html/foodguide.js',
);
if (foodguideBundle) {
	for (const imported of foodguideBundle[1].imports) {
		if (imported.kind === 'import-statement' && imported.path.startsWith('dist/')) {
			preloadTags.push(
				`\t\t<link rel="modulepreload" href="${imported.path.slice('dist/'.length)}" />`,
			);
		}
	}
}
const spriteManifest = JSON.parse(
	await readFile(new URL('../dist/img/sprites/sprites.json', import.meta.url), 'utf8'),
);
preloadTags.push(
	'\t\t<link rel="preload" href="img/sprites/sprites.json" as="fetch" crossorigin />',
);
for (const sheet of spriteManifest.sheets) {
	preloadTags.push(`\t\t<link rel="preload" href="${sheet}" as="image" type="image/webp" />`);
}
const index = new URL('../dist/index.html', import.meta.url);
const html = (await readFile(index, 'utf8'))
	.replaceAll(/\s*<link rel="modulepreload"[^>]*>/g, '')
	.replace(
		/(<link rel="manifest")/,
		preloadTags.length ? `${preloadTags.join('\n')}\n\t\t$1` : '$1',
	);
await writeFile(
	index,
	html.replaceAll(
		/(src|href)="(foodguide\.js|offline\.js|style\/main\.css)"/g,
		(_, attr, path) => {
			if (!entries.has(path)) {
				throw new Error(`Missing browser entry point: ${path}`);
			}
			return `${attr}="${entries.get(path)}"`;
		},
	),
);
