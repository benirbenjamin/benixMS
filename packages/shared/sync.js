// Fallback entry for bundlers (e.g. Metro) that do not use package.json "exports".
// The canonical entry is ./dist/sync.js via the "exports" map.
export * from './dist/sync.js';
