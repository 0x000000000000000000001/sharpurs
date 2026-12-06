// Exercise the native FFI source directly; the JavaScript host is the oracle.
import assert from 'node:assert/strict';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeString, patternString } from '../src/Sharpurs/FsAst.js';
import { command, withFixtureDirectory } from './support/fixtures.mjs';

// Go strings preserve isolated UTF-16 code units as WTF-8. Iterating JavaScript
// code points keeps valid surrogate pairs in their ordinary UTF-8 form.
function wtf8(value) {
  return [...value].flatMap(character => {
    const point = character.codePointAt(0);
    return point >= 0xd800 && point <= 0xdfff
      ? [0xed, 0x80 | (point >> 6 & 0x3f), 0x80 | (point & 0x3f)]
      : [...Buffer.from(character)];
  });
}

const cases = [
  ['empty', ''],
  ['ascii', 'literal text'],
  ['quotes and backslashes', '"\\'],
  ['controls', '\0\b\f\n\r\t\x1f'],
  ['unicode', 'é中\ud7ff\ue000'],
  ['astral pair', '\ud834\udf06'],
  ['astral boundaries', '\ud800\udc00\udbff\udfff'],
  ['reversed pair', '\udf06\ud834'],
  ['high surrogate', '\ud834'],
  ['low surrogate', '\udf06'],
  ['first high surrogate', '\ud800'],
  ['last high surrogate', '\udbff'],
  ['first low surrogate', '\udc00'],
  ['last low surrogate', '\udfff'],
  ['two high surrogates', '\ud800\ud834'],
  ['two low surrogates', '\udc00\udf06'],
  ['mixed scalar and isolated units', 'a\ud834\n𝌆\udf06z'],
].map(([name, value]) => ({ name, input: wtf8(value), value }));

for (let unit = 0xd800; unit <= 0xdfff; unit++) {
  const value = String.fromCharCode(unit);
  cases.push({ name: `isolated unit ${unit.toString(16)}`, input: wtf8(value), value });
}

// Malformed non-WTF-8 input keeps Go's existing replacement-per-invalid-byte
// behavior. Surrogate decoding must require all three bytes of a valid triplet.
cases.push(
  { name: 'invalid leading byte', input: [0xff], value: '\ufffd' },
  { name: 'truncated surrogate', input: [0xed, 0xa0], value: '\ufffd\ufffd' },
  { name: 'invalid surrogate suffix', input: [0xed, 0xa0, 0x20], value: '\ufffd\ufffd ' },
  { name: 'invalid continuation', input: [0xed, 0xc0, 0x80], value: '\ufffd\ufffd\ufffd' },
);

const rows = cases.map(({ name, input, value }) => {
  const pattern = patternString(value);
  return `{${JSON.stringify(name)}, []byte{${input.join(',')}}, ${JSON.stringify(escapeString(value))}, PatternStringResult{Code: ${JSON.stringify(pattern.code)}, Utf16: ${pattern.utf16}}}`;
});
const testSource = `package Sharpurs_FsAst

import "testing"

func TestStringHostParity(t *testing.T) {
  cases := []struct {
    name string
    input []byte
    escaped string
    pattern PatternStringResult
  }{
    ${rows.join(',\n    ')},
  }
  for _, tc := range cases {
    t.Run(tc.name, func(t *testing.T) {
      input := string(tc.input)
      if got := EscapeString(input); got != tc.escaped {
        t.Errorf("EscapeString(%x) = %q; want %q", tc.input, got, tc.escaped)
      }
      if got := PatternString(input); got != tc.pattern {
        t.Errorf("PatternString(%x) = %+v; want %+v", tc.input, got, tc.pattern)
      }
    })
  }
}
`;

const transcript = [];
await withFixtureDirectory('sharpurs-native-strings-', { transcript }, async directory => {
  await copyFile(fileURLToPath(new URL('../src/Sharpurs/FsAst.go', import.meta.url)), join(directory, 'FsAst.go'));
  await writeFile(join(directory, 'strings_test.go'), testSource);
  const result = command(process.env.GO || 'go', ['test', '-v', 'FsAst.go', 'strings_test.go'], directory, { transcript });
  assert.match(result.stdout, /PASS/);
  console.log(`native string escaping: ${cases.length} JS/Go cases passed`);
});
