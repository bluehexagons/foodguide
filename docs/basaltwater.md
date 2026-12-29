# Basaltwater integration

[Basaltwater](https://github.com/bluehexagons/basaltwater) is optional. Its files point
at the commands in the [development guide](development.md), which work without it.

| File                                                        | Purpose                                            |
| ----------------------------------------------------------- | -------------------------------------------------- |
| [`basaltwater.json`](../basaltwater.json)                   | Site deployment and the CI steps.                  |
| [`basaltwater-agent.json`](../basaltwater-agent.json)       | Tools the checks need and Firefox runs for agents. |
| [`t3.json`](../t3.json)                                     | T3 Code actions and dependency setup in worktrees. |
| [`.basaltwater/cleanup.json`](../.basaltwater/cleanup.json) | Which ignored directories a build recreates.       |

After changing a script, tool or output path, look for files that no longer match:

```bash
basaltw manifest survey
```

[Deployment](deployment.md#basaltwater) covers hosting the site.

## CI

The `ci` steps install the lockfile, build the production site and run `check:ci`:

```bash
basaltw manifest ci --dry-run --json
basaltw manifest ci --json
```

A worker needs the Node version in `.nvmrc`, plus Git, Bash, `flock` and `rsync` for the
deployment tests. The dependency audit and Chromium smoke tests run in
[GitHub Actions](development.md#github-actions), which also gates GitHub Pages.

## Check a production build

After `npm run build:site`, check the files and links in `dist/` for both routes. Then
request them through the deployment's Nginx rules on a private socket:

```bash
basaltw manifest check-output --component site --require-complete
basaltw manifest check-output --component portfolio-path --require-complete
basaltw manifest rehearse --component site
basaltw manifest rehearse --component portfolio-path
```

Files under `_immutable/` are cached for a year. When changing how the site is packaged,
copy the previous `dist/` to `build/previous` and add `--previous build/previous` to find
a file that changed without a new name. These checks do not run the page's JavaScript.
Use the [browser tests](development.md#commands) for that.

## Cleanup

Measure the ignored directories, then preview removal of the generated ones:

```bash
basaltw agent storage project "$PWD" --json
basaltw agent storage clean-generated "$PWD" --rule site-build
```

Both commands leave files in place. Without Basaltwater, delete `dist/`, `build/` and
`html/img/sprites/`. The next `npm run build:site` recreates them.
