// Reject the upstream CoreFn format before an AOT test reaches generation.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function checkTypedCoreFn(file) {
  const core = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(core?.dataDecls) || !Array.isArray(core?.classDecls)) {
    throw new Error(`Expected typed CoreFn with dataDecls and classDecls arrays: ${file}. Select the TAST fork of purs using PURS or PATH.`);
  }
}

export function checkTypedOutput(directory) {
  const modules = readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory());
  if (!modules.length) throw new Error(`No typed CoreFn modules in ${directory}`);
  for (const module of modules) checkTypedCoreFn(join(directory, module.name, 'corefn.json'));
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/support/tast.mjs MODULE/corefn.json');
    checkTypedCoreFn(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
