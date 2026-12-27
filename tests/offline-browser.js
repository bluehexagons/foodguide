import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import httpServer from 'http-server';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';

const browserType = process.env.PLAYWRIGHT_BROWSER === 'firefox' ? firefox : chromium;

const root = new URL('../dist/', import.meta.url);
const originalWorker = await readFile(new URL('sw.js', root), 'utf8');
const newline = originalWorker.indexOf('\n');
const originalConfig = JSON.parse(originalWorker.slice('const config = '.length, newline - 1));
const stylesheet = originalConfig.assets.find(({ path }) =>
	/^_immutable\/main-[A-Z0-9]+\.css$/.test(path),
)?.path;
assert.ok(stylesheet, 'The production worker verifies the fingerprinted stylesheet');
const digest = data => createHash('sha256').update(data).digest('hex');
const contentTypes = new Map([
	['.js', 'text/javascript'],
	['.css', 'text/css'],
	['.htm', 'text/html'],
	['.html', 'text/html'],
	['.json', 'application/json'],
	['.png', 'image/png'],
	['.svg', 'image/svg+xml'],
	['.webmanifest', 'application/manifest+json'],
	['.webp', 'image/webp'],
]);

// Cookbook rendering is optimistic; wait for the queued storage write before closing a page.
const waitForSavedDish = (page, name) =>
	page.waitForFunction(
		name =>
			JSON.parse(localStorage.getItem('foodGuidePersonalData') ?? 'null')?.dishes.some(
				dish => dish.name === name,
			),
		name,
	);

test('CI smoke: a localized deep link opens without showing the default panel', async t => {
	const browser = await browserType.launch({ headless: true });
	const server = httpServer.createServer({ root: fileURLToPath(root), cache: -1 });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(async () => {
		await browser.close();
		await new Promise(resolve => server.server.close(resolve));
	});
	const page = await browser.newPage({
		locale: 'es-ES',
		viewport: { width: 768, height: 800 },
		serviceWorkers: 'block',
	});
	await page.addInitScript(() => {
		window.startupShifts = [];
		if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
			new PerformanceObserver(list => {
				for (const entry of list.getEntries()) {
					if (!entry.hadRecentInput) {
						window.startupShifts.push(entry.value);
					}
				}
			}).observe({ type: 'layout-shift', buffered: true });
		}
	});
	let releaseBundle;
	const blocked = new Promise(resolve => {
		releaseBundle = resolve;
	});
	await page.route('**/_immutable/foodguide-*.js', async route => {
		await blocked;
		await route.continue();
	});
	const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
	const url = `http://127.0.0.1:${server.server.address().port}/#discovery?game=together`;
	try {
		await page.goto(url, { waitUntil: 'commit' });
		await page.waitForFunction(() => document.querySelector('link[rel="stylesheet"]')?.sheet);
		await frame();
		await frame();
		assert.equal(await page.locator('#main').getAttribute('aria-busy'), 'true');
		assert.equal(await page.locator('#simulator .instructions').isVisible(), false);
	} finally {
		releaseBundle();
	}
	await page.locator('#discovery').waitFor();
	assert.equal(await page.locator('html').getAttribute('lang'), 'es');
	assert.equal(await page.locator('#tab-discovery').getAttribute('aria-selected'), 'true');
	await frame();
	await frame();
	const shifts = await page.evaluate(() => window.startupShifts);
	assert.ok(shifts.reduce((sum, shift) => sum + shift, 0) < 0.1, `Layout shifts: ${shifts}`);
});

for (const scope of ['/', '/foodguide/']) {
	test(`CI smoke: offline guide and safe updates at ${scope}`, { timeout: 60000 }, async t => {
		let worker = originalWorker;
		let version = await readFile(new URL('version.js', root));
		let broken = true;
		const server = createServer(async (request, response) => {
			try {
				const path = new URL(request.url, 'http://localhost').pathname;
				if (!path.startsWith(scope)) {
					response.writeHead(404).end();
					return;
				}
				const relative = path.slice(scope.length) || 'index.html';
				if (relative.includes('..')) {
					response.writeHead(400).end();
					return;
				}
				const body =
					relative === 'sw.js'
						? worker
						: relative === 'version.js'
							? version
							: await readFile(new URL(relative, root));
				if (broken === true && relative === stylesheet) {
					response.writeHead(503).end();
					return;
				}
				const type = contentTypes.get(extname(relative)) ?? 'application/octet-stream';
				response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
				response.end(
					broken === 'mismatch' && relative === 'version.js'
						? 'different deployment'
						: body,
				);
			} catch {
				response.writeHead(404).end();
			}
		});
		await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
		t.after(() => new Promise(resolve => server.close(resolve)));
		const browser = await browserType.launch({ headless: true });
		t.after(() => browser.close());
		const context = await browser.newContext();
		const url = `http://127.0.0.1:${server.address().port}${scope}`;
		let page = await context.newPage();
		await page.goto(url + '#simulator?game=together&ingredients=carrot,carrot,carrot,meat');
		await page.waitForFunction(() =>
			document
				.querySelector('#offline-status')
				.textContent.includes('Offline download failed'),
		);
		assert.equal(
			await page.evaluate(() => caches.keys().then(keys => keys.length)),
			0,
			'A failed first download leaves no usable cache',
		);
		broken = false;
		await page.goto(url + '#about');
		await page.locator('#offline-retry').click();
		await page.waitForFunction(
			() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
		);
		await page.goto(url + '#simulator?game=together&ingredients=carrot,carrot,carrot,meat');
		await page.evaluate(() =>
			navigator.serviceWorker.ready.then(
				() =>
					new Promise(resolve => {
						if (navigator.serviceWorker.controller) {
							resolve();
						} else {
							navigator.serviceWorker.addEventListener('controllerchange', resolve, {
								once: true,
							});
						}
					}),
			),
		);
		const manifest = await page.evaluate(async () =>
			(await fetch('manifest.webmanifest')).json(),
		);
		assert.equal(manifest.scope, './');
		assert.deepEqual(
			manifest.icons.map(icon => icon.sizes),
			['192x192', '512x512'],
		);
		await page.locator('#cookbook-dish-name').fill('Offline dinner');
		await page.getByRole('button', { name: 'Save dish', exact: true }).click();
		await page.waitForFunction(() => document.querySelectorAll('.cookbook-card').length === 1);
		await waitForSavedDish(page, 'Offline dinner');
		await context.setOffline(true);
		await page.close();
		page = await context.newPage();
		await page.goto(
			url + '?installed=1#simulator?game=together&ingredients=carrot,carrot,carrot,meat',
		);
		await page.waitForFunction(
			() => document.querySelectorAll('#simulator .ingredient[data-id]').length === 4,
		);
		assert.equal(
			await page.locator('.cookbook-card .cookbook-dish-name').textContent(),
			'Offline dinner',
		);
		await page.locator('#language-picker').selectOption('es');
		await page.locator('#simulator .ingredientpicker').fill('Zanahoria');
		await page
			.locator('#simulator')
			.getByRole('option', { name: 'Zanahoria 3', exact: true })
			.waitFor();
		const assets = await page.evaluate(
			async paths => {
				for (const path of paths) {
					let response;
					try {
						response = await fetch(path);
					} catch {
						return path;
					}
					if (!response.ok) {
						return path;
					}
				}
				return null;
			},
			originalConfig.assets.map(asset => asset.path),
		);
		assert.equal(assets, null, 'Every deployed asset is available offline');
		await page.locator('#language-picker').selectOption('en');
		await context.setOffline(false);
		// A registration can outlive manually cleared or evicted cached assets.
		await page.evaluate(async () => {
			for (const key of await caches.keys()) {
				await caches.delete(key);
			}
		});
		await page.reload();
		await page.waitForFunction(() =>
			document
				.querySelector('#offline-status')
				.textContent.includes('Offline download failed'),
		);
		assert.equal(await page.locator('.cookbook-dish-name').textContent(), 'Offline dinner');
		await page.goto(url + '#about');
		await page.locator('#offline-retry').click();
		await page.waitForFunction(
			() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
		);
		await context.setOffline(true);
		await page.reload();
		await page.waitForFunction(
			() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
		);
		await context.setOffline(false);
		const nextBuild = () => {
			version = Buffer.from(
				`document.getElementById('build-version').textContent = 'Test upgrade';\n`,
			);
			const config = structuredClone(originalConfig);
			config.id = 'test-upgrade';
			config.assets.find(asset => asset.path === 'version.js').hash = digest(version);
			worker = `const config = ${JSON.stringify(config)};\n${originalWorker.slice(newline + 1)}`;
		};
		nextBuild();
		broken = true;
		await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			await registration.update();
		});
		await page.waitForFunction(
			async () =>
				document
					.querySelector('#offline-status')
					.textContent.includes('Update download failed') &&
				!(await navigator.serviceWorker.getRegistration()).installing &&
				(await caches.keys()).length === 1 &&
				!(await navigator.serviceWorker.getRegistration()).waiting,
		);
		await context.setOffline(true);
		await page.reload();
		await page.waitForFunction(
			() => document.querySelector('.cookbook-dish-name')?.textContent === 'Offline dinner',
		);
		await context.setOffline(false);
		broken = 'mismatch';
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
		await page.waitForFunction(
			async () =>
				document
					.querySelector('#offline-status')
					.textContent.includes('Update download failed') &&
				!(await navigator.serviceWorker.getRegistration()).installing &&
				(await caches.keys()).length === 1 &&
				!(await navigator.serviceWorker.getRegistration()).waiting,
		);
		broken = false;
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
		await page.waitForFunction(() => !document.querySelector('#offline-update').hidden);
		// An evicted waiting build cannot be activated until it is restored.
		await page.evaluate(() =>
			caches.delete(`foodguide:${location.origin}${location.pathname}:test-upgrade`),
		);
		assert.equal(
			await page.evaluate(async () => {
				const registration = await navigator.serviceWorker.getRegistration();
				const channel = new MessageChannel();
				return new Promise(resolve => {
					channel.port1.onmessage = event => {
						channel.port1.close();
						resolve(event.data);
					};
					registration.waiting.postMessage({ type: 'ACTIVATE' }, [channel.port2]);
				});
			}),
			'MISSING',
		);
		// Rechecking an evicted update must also remove the banner's space from the header.
		await page.locator('#offline-update').click();
		await page.waitForFunction(() => document.querySelector('#offline-update').hidden);
		assert.equal(
			await page
				.locator('#offline-update')
				.evaluate(
					button =>
						button.closest('header .personal-status')?.getBoundingClientRect().height ??
						0,
				),
			0,
		);
		await page.reload();
		await page.waitForFunction(
			async () =>
				document
					.querySelector('#offline-status')
					.textContent.includes('Update download failed') &&
				!(await navigator.serviceWorker.getRegistration()).installing,
		);
		await page.goto(url + '#about');
		await page.locator('#offline-retry').click();
		await page.waitForFunction(() => !document.querySelector('#offline-update').hidden);
		const second = await context.newPage();
		await second.goto(url);
		await page.locator('#offline-update').click();
		await page.waitForFunction(() =>
			document
				.querySelector('#offline-status')
				.textContent.startsWith('Close other guide tabs'),
		);
		await page.setViewportSize({ width: 320, height: 812 });
		for (const locale of ['en', 'es', 'pt-BR', 'ru', 'zh']) {
			await page.locator('#language-picker').selectOption(locale);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
				true,
				`${locale}: update notice fits a narrow screen`,
			);
			assert.ok((await page.locator('#offline-update').textContent()).trim());
		}
		await page.locator('#language-picker').selectOption('en');
		await second.close();
		await page.locator('#offline-update').click();
		await page.waitForFunction(
			() => document.querySelector('#build-version').textContent === 'Test upgrade',
		);
		assert.equal(await page.locator('.cookbook-dish-name').textContent(), 'Offline dinner');
		assert.equal(await page.evaluate(() => caches.keys().then(keys => keys.length)), 1);
		await context.setOffline(true);
		await page.reload();
		await page.waitForFunction(
			() => document.querySelector('#build-version').textContent === 'Test upgrade',
		);
	});
}

test(
	'an evicted waiting update preserves offline relaunch and can be repaired',
	{ timeout: 60000 },
	async t => {
		const originalVersion = await readFile(new URL('version.js', root), 'utf8');
		const nextVersion =
			"document.getElementById('build-version').textContent = 'Repaired build';\n";
		const config = structuredClone(originalConfig);
		config.id = 'test-repair';
		config.assets.find(asset => asset.path === 'version.js').hash = digest(nextVersion);
		let deployed = false;
		const server = httpServer.createServer({
			root: fileURLToPath(root),
			cache: -1,
			before: [
				(request, response, next) => {
					if (!request.url.startsWith('/guide/')) {
						response.writeHead(200, { 'Content-Type': 'text/html' });
						response.end('<p>Test observer</p>');
						return;
					}
					request.url = request.url.slice('/guide'.length);
					if (deployed && (request.url === '/sw.js' || request.url === '/version.js')) {
						const body =
							request.url === '/sw.js'
								? `const config = ${JSON.stringify(config)};\n${originalWorker.slice(newline + 1)}`
								: nextVersion;
						response.writeHead(200, {
							'Content-Type': 'text/javascript',
							'Cache-Control': 'no-store',
						});
						response.end(body);
						return;
					}
					next();
				},
			],
		});
		const browser = await browserType.launch({ headless: true });
		t.after(async () => {
			await browser.close();
			await new Promise(resolve => server.server.close(resolve));
		});
		await new Promise((resolve, reject) => {
			server.server.once('error', reject);
			server.listen(0, '127.0.0.1', resolve);
		});
		const context = await browser.newContext();
		const origin = `http://127.0.0.1:${server.server.address().port}`;
		const guideUrl = origin + '/guide/';
		const observer = await context.newPage();
		await observer.goto(origin);
		let page = await context.newPage();
		await page.goto(guideUrl + '#about');
		await page.waitForFunction(
			() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
		);
		deployed = true;
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
		await page.locator('#offline-update').waitFor();
		await page.evaluate(url => caches.delete(`foodguide:${url}:test-repair`), guideUrl);
		await context.setOffline(true);
		await page.close();
		await observer.waitForFunction(async url => {
			const registration = await navigator.serviceWorker.getRegistration(url);
			return registration?.active?.state === 'activated' && !registration.waiting;
		}, guideUrl);

		page = await context.newPage();
		await page.goto(guideUrl + '#about');
		const version = page => page.evaluate(async () => (await fetch('version.js')).text());
		assert.equal(await version(page), originalVersion);
		assert.equal(await page.locator('#tab-about').getAttribute('aria-selected'), 'true');
		const second = await context.newPage();
		await second.goto(guideUrl + '#about');
		await context.setOffline(false);
		await page.locator('#offline-retry').click();
		await page.waitForFunction(
			() => document.querySelector('#build-version').textContent === 'Repaired build',
		);
		await context.setOffline(true);
		assert.equal(await version(page), nextVersion);
		assert.equal(
			await version(second),
			originalVersion,
			'An open fallback tab keeps its build',
		);
		await second.reload();
		assert.equal(await version(second), nextVersion);
	},
);

test('offline data and assets survive a full browser restart', { timeout: 60000 }, async t => {
	const profile = await mkdtemp(join(tmpdir(), 'foodguide-offline-profile-'));
	const server = httpServer.createServer({ root: fileURLToPath(root), cache: -1 });
	let context;
	t.after(async () => {
		await context?.close();
		await new Promise(resolve => server.server.close(resolve));
		await rm(profile, { recursive: true, force: true });
	});
	await new Promise((resolve, reject) => {
		server.server.once('error', reject);
		server.listen(0, '127.0.0.1', resolve);
	});
	const url = `http://127.0.0.1:${server.server.address().port}/#simulator?game=together&ingredients=carrot,carrot,carrot,meat`;
	context = await browserType.launchPersistentContext(profile, { headless: true });
	let page = context.pages()[0] ?? (await context.newPage());
	await page.goto(url);
	await page.waitForFunction(
		() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
	);
	await page.locator('#cookbook-dish-name').fill('Dinner after restart');
	await page.getByRole('button', { name: 'Save dish', exact: true }).click();
	await page.waitForFunction(
		() => document.querySelector('.cookbook-dish-name')?.textContent === 'Dinner after restart',
	);
	await waitForSavedDish(page, 'Dinner after restart');
	await context.close();
	// This launches a new browser process using only the saved on-disk profile.
	context = await browserType.launchPersistentContext(profile, { headless: true });
	await context.setOffline(true);
	page = context.pages()[0] ?? (await context.newPage());
	await page.goto(url);
	await page.waitForFunction(
		() => document.querySelector('#offline-status').textContent === 'Ready to use offline.',
	);
	assert.equal(await page.locator('.cookbook-dish-name').textContent(), 'Dinner after restart');
	assert.match(await page.locator('#results').textContent(), /Meatballs/);
	await page.locator('#language-picker').selectOption('ru');
	assert.equal(
		await page
			.locator('#simulator .ingredient[data-id^="carrot"] .ingredient-name')
			.first()
			.textContent(),
		'Морковь',
	);
	assert.equal(
		await page.evaluate(async () => (await fetch('img/sprites/sprites.json')).ok),
		true,
	);
});
