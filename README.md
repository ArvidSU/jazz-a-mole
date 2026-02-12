# jazz-a-mole

SvelteKit app for building and testing a Jazz-powered interface.

## Prerequisites

- Node.js 20+ (or Bun)
- pnpm

## Install

```bash
pnpm install
```

## Development

```bash
pnpm dev
```

## Quality checks

```bash
pnpm check
pnpm lint
pnpm test:e2e
```

## Build and preview

```bash
pnpm build
pnpm preview
```

## Useful scripts

- `pnpm dev` - start local dev server
- `pnpm build` - type-check and build production assets
- `pnpm preview` - preview the production build locally
- `pnpm check` - sync SvelteKit and run type checks
- `pnpm lint` - run Prettier check and ESLint
- `pnpm format` - format files with Prettier
- `pnpm test:e2e` - run Playwright end-to-end tests
- `pnpm test:e2e:ui` - run Playwright tests with UI mode

## Project layout

- `src/` - app source code
- `static/` - static assets
- `tests/` - Playwright end-to-end tests
