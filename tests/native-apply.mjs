// Native calls must preserve argument boundaries in executable F#, including
// constructor applications and negative literals.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import * as NativeModule from '../output/Sharpurs.Native.Module/index.js';
import * as Emit from '../output/Sharpurs.Native.Emit/index.js';
import * as IR from '../output/Sharpurs.Native.IR/index.js';
import * as Types from '../output/Sharpurs.Native.Types/index.js';
import { printModule } from '../output/Sharpurs.Printer/index.js';
import { Just } from '../output/Data.Maybe/index.js';
import { readCoreFn } from './support/corefn.mjs';
import { compileFixtures, copyFixtures, runFsharp, withFixtureDirectory } from './support/fixtures.mjs';

const fixtures = fileURLToPath(new URL('./fixtures/native-apply/', import.meta.url));
const transcript = [];
await withFixtureDirectory('sharpurs-native-apply-', { transcript }, async directory => {
  await copyFixtures(fixtures, directory, ['NativeApply.purs']);
  compileFixtures(directory, ['NativeApply.purs'], { transcript });
  const source = (await readCoreFn(directory)).get('NativeApply');
  assert.ok(source, 'load the real typed compiler output');
  const native = NativeModule.compile(source);
  assert.ok(native instanceof Just, 'the fixture must use whole-module native emission');

  const int = Types.NativeInt.value;
  const negative = Emit.renderExpr(new IR.NativeApply(
    new IR.NativeVar('id', new Types.NativeFunction([int], int)),
    [new IR.NativeIntLit(-3)],
  ));
  assert.ok(negative instanceof Just);
  const assertions = `
if unbox<int> NativeApply_answer <> 42 then failwith "constructor arguments"
if unbox<int> NativeApply_pairAnswer <> 13 then failwith "multi-field constructor argument"
if unbox<int> NativeApply_nestedAnswer <> 9 then failwith "nested calls"
if ${negative.value0} <> -3 then failwith "negative literal argument"
printfn "native apply: 4 runtime checks passed"
`;
  await writeFile(join(directory, 'NativeApply.fs'), 'module NativeApply\n\n' + printModule(native.value0) + assertions);
  const result = runFsharp(directory, 'NativeApply.fs', { transcript });
  assert.match(result.stdout, /native apply: 4 runtime checks passed/);
  console.log('native apply: real TAST, constructor arguments, nested calls and negative literals passed');
});
