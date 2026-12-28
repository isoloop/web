// The generator isolate's module, which the shell spawns by URL
// (`./generator.ts?isolate`): seeded NDJSON logs written to OPFS, or to
// memory where OPFS is missing (apps/editor/generator).
export { default } from 'editor-generator/isolate';
