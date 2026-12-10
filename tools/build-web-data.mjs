#!/usr/bin/env node
/**
 * build-web-data.mjs — the browser needs the seed script and the current seed
 * version. The version is a hash of data/curriculum.json, so a stale browser
 * store re-seeds itself instead of silently serving last week's catalogue.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const curriculum = JSON.parse(readFileSync(join(root, 'data/curriculum.json'), 'utf8'));
const version = createHash('sha256').update(JSON.stringify(curriculum)).digest('hex').slice(0, 12);

mkdirSync(join(root, 'web/data'), { recursive: true });
copyFileSync(join(root, 'data/seed.cypher'), join(root, 'web/data/seed.cypher'));
writeFileSync(
  join(root, 'web/data/meta.json'),
  JSON.stringify(
    {
      version,
      courses: curriculum.courses.length,
      institution: curriculum.meta.institution,
      catalogueYear: curriculum.meta.catalogueYear,
      program: curriculum.program.code,
    },
    null,
    2
  ) + '\n'
);
console.log(`web/data: seed.cypher + meta.json (version ${version})`);
