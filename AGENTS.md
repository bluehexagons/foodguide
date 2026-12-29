# Food Guide

Follow the [development guide](docs/development.md). Run `npm run check:ci` before
committing, then the browser checks that [match the change](docs/development.md#commands).

- Edit `src/` and `tools/`. The JavaScript in `html/` and `scripts/generate-sprites.js`
  are compiled output that Git ignores.
- Run one browser suite at a time. The full suites take tens of minutes, so use name
  filters while editing and resume only the tests that remain.
- Add UI text to `src/strings.ts` and every dictionary in `src/locales/`.
  [Localization guide](docs/localization.md)
- Keep shared links, saved inventories, cookbooks and backups from earlier versions
  readable. Keep the site usable from a subdirectory such as `/foodguide/`.
- Pushing to `main` publishes GitHub Pages once the checks pass.
- For web edits check for an existing preview of this checkout. Run
  `npm run generate-sprites` to refresh `html/`, or `npm run build:site` if it serves
  `dist/`. The offline worker can keep showing the previous build, so
  [clear it](docs/deployment.md#offline-build) before verifying the change there.

Basaltwater is optional. [Integration notes](docs/basaltwater.md) cover CI, build
checks and cleanup. Where it is installed, run `basaltw manifest survey` after changing
a script, tool or output path that `basaltwater.json`, `basaltwater-agent.json` or
`t3.json` names.
