# Deployment

Deploy the complete `dist/` directory produced by the production build.
The unpackaged development and library output remains in `html/`.

```bash
npm ci --ignore-scripts --include=dev
npm run build:site
```

`build:site` compiles the modules, generates WebP sprites, and bundles the browser
JavaScript and CSS under `_immutable/` with content-fingerprinted names. It
generates the offline worker against the finished output.
Use Node.js 26.15.0 or a newer Node 26 release and include development
dependencies. Sharp is required to generate the sprite assets.
Serve `index.html` as the directory index so the guide opens
without a filename, for example `https://foodguide.bluehexagons.com/#discovery?game=together`.
Keep `index.htm` and `entry-redirect.js` available for legacy links; the redirect
preserves query strings and fragments. Relative URLs also support subpaths such as
`/foodguide/` on GitHub Pages and the portfolio domain.

## Basaltwater

`basaltwater.json` builds the complete site once and serves that output at both
the supplied deployment domain and `bluehexagons.com/foodguide/`. Deploy it with
the portfolio repository in the same setup command so Nginx retains both routes:

```bash
basaltw setup server_web SERVER_IP deploy --cloudflare \
    --deploy bluehexagons.com https://github.com/bluehexagons/bluehexagons.git \
    --deploy foodguide.bluehexagons.com https://github.com/bluehexagons/foodguide.git
```

The checked-in `.nvmrc` selects Node 26 for the isolated build account. The
manifest installs development dependencies with lifecycle scripts disabled;
`build:site` compiles the TypeScript modules before packaging the site. Use
`basaltw patch` for later deployments. Add `--build-on SAVED-BUILDER` to build on an
enrolled builder instead of the server.
The first interactive setup creates the Cloudflare tunnel. Configure both
hostnames in Cloudflare DNS. `/foodguide` redirects to `/foodguide/` so relative
module and image URLs work.

[Check the build](basaltwater.md#check-a-production-build) before deploying. Afterwards,
check the caching, compression and files that visitors receive on both routes:

```bash
basaltw manifest check-site https://foodguide.bluehexagons.com/ https://bluehexagons.com/foodguide/
```

The report includes the SHA-256 of each page. It matches `sha256sum dist/index.html` from
a build of the same revision.

## GitHub Pages

`.github/workflows/deploy.yml` runs on pushes to `main` and manual dispatch. It
runs formatting, lint, types, unit tests, dependency auditing, and a small Chromium
smoke suite. Full browser/accessibility audits are developer-run. It then builds
a fresh checkout, uploads `dist/`, and deploys to the `github-pages` environment.
Configure the repository's Pages
source as **GitHub Actions**. Deployment jobs receive only their required token
permissions. New commits cancel obsolete shared checks; the Pages concurrency group
serializes only publication, so an older check run cannot block new checks.

## Offline build

`npm run build:site` generates the production `dist/sw.js`. The development
command `npm run generate-sprites` generates `html/sw.js`. The worker installs
after page startup and caches the sprite sheets. The original images remain
available online as a fallback. The worker's identity hashes the runtime files
and worker code. Each download verifies
every file's SHA-256 before the build can activate. Declarations and source maps
are excluded from the download. Both root and subdirectory hosting are supported.
Do not generate the worker before changing any deployed asset. This also protects
against files changing during publication: a mixed download fails rather than
replacing the previous offline copy.

Serve over HTTPS (localhost is allowed for development), with JavaScript MIME
types for `sw.js` and `application/manifest+json` for `manifest.webmanifest`. Avoid
long cache lifetimes for `sw.js` and HTML. Registration bypasses the HTTP cache
when checking the worker. On Basaltwater, hashed bundles under `_immutable/`
and hashed sprite images receive a long cache lifetime. Cloudflare can use
the origin cache policy for those assets. The worker handles its own directory,
and caches are isolated by scope.

For local development, unregister the worker and clear its Cache Storage in
browser developer tools when you need to see unbuilt edits immediately. Build
and reload to test the normal offline update flow.

A completion marker is written only after all files verify. Status checks validate
the full asset list, including before a waiting update activates. If Cache Storage
is cleared while the worker survives, navigation falls back to the network until
**Retry download** restores a verified copy. This does not clear inventories or
cookbook data. Downloads cancel sibling requests after a failure and time out a
stalled file after 30 seconds. An abort during hashing or cache writes also rejects
the build, even if no network request is still pending. Cache Storage read failures
fall back to the network without blocking an online navigation.
