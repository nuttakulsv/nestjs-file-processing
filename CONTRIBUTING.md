# Contributing

Bug reports and pull requests are welcome. Issues and PRs can be written in English or Thai.

## Setup

```bash
git clone https://github.com/nuttakulsv/nestjs-file-processing.git
cd nestjs-file-processing
npm install
npm test
```

Node.js 20.19 or newer. `npm run example` builds the library and starts the example app on port 3000.

## Before opening a PR

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
```

- Add a test for the behaviour you change. Upload behaviour is easiest to cover in `test/upload.e2e.spec.ts`.
- Test files live in `test/fixtures` and are produced by `npm run fixtures`. If you need a new one, add it to `scripts/make-fixtures.mjs` instead of committing a file you made by hand. Never commit real photos, real customer lists or anything else with personal data.
- Keep the public API small. If a feature can be done with a hook or a few lines in the app, it probably belongs in the README rather than in the library.

## Commit messages

Short, imperative, in English: `fix: keep Thai file names in S3 keys`, `docs: add R2 example`.
