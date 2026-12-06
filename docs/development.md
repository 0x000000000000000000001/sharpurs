# Development setup

## Checkout layout

Run build and test commands from the compiler repository root, containing
`package.json`, `spago.yaml` and `bin/sharpurs`. The source dependencies in
[spago.yaml](../spago.yaml) must exist before `npm ci` runs its build hook:

| Relative path from this checkout | Purpose |
| --- | --- |
| `../../purescript-backend-optimizer` | Shared PBO source checkout. |
| `../../mu` | Embedded PureScript frontend. |
| `../sharpurs-st`, `../sharpurs-unsafe-coerce`, `../sharpurs-assert` | Local package overrides for the compiler build. |
| Other `../sharpurs-*` checkouts listed in [bin/pkg](../bin/pkg) | Language fixtures and native library tests. |
| `../../purescript` | TAST-capable compiler fork for file-based application inputs and fixture tests. |
| `../../gopurs/gopurs` and `../../gopurs/gopurs-*` | Compiler and native libraries used to build the Go host. |

PBO and mu are local path dependencies. Record their Git revisions alongside
sharpurs when reporting a failure or comparing generations; the path alone
does not identify their source version. The validation reports retain the
revisions used for historical runs.

## Compiler hosts

Both hosts embed mu, PBO and the F# generator. The launcher `bin/sharpurs`
selects `bin/sharpurs-native` when available and otherwise uses
`bin/sharpurs.js`. Set `SHARPURS_JS=1` to choose Node.js explicitly.

For the Node.js host, select Node.js and a compatible Spago on `PATH`, then:

```sh
npm ci                 # install dependencies and build the JavaScript host
npm run build          # rebuild and bundle bin/sharpurs.js
SHARPURS_JS=1 ./bin/sharpurs --help
```

[scripts/build.mjs](../scripts/build.mjs) runs `spago build` and `spago bundle`.
`SPAGO=/absolute/path/to/spago` overrides the executable. The shared tool
selection puts this repository's `node_modules/.bin` first and removes
npm-injected ancestor tool directories to avoid selecting an unrelated Spago.
The PureScript compiler package is declared in [package.json](../package.json).

For the native host, provide a current gopurs executable, Go, the `gopurs-*`
library checkouts and registry packages already downloaded into `.spago`:

```sh
npm run build:native
# The same build without npm:
bash tools/build-native.sh
```

The native build compiles sources in memory through mu. It does not invoke
Node.js, `purs` or the Spago CLI. `GOPURS_BIN`, `GOPURS_LIBRARY_ROOT`,
`SHARPURS_PBO_DIR`, `SHARPURS_MU_DIR` and `SHARPURS_SPAGO_CACHE` override
checkout/cache locations. `SHARPURS_NATIVE_WORK` and `SHARPURS_NATIVE_OUTPUT`
select its disposable workspace and output binary; `--keep-workspace` retains
the generated Go project for inspection. Run the script with `--help` for flags.

The .NET 8 SDK is needed to compile and execute the generated F#/C# projects
and to run executable tests.

## Application inputs

Choosing a compiler host and choosing an application frontend are independent:

| Invocation | Input |
| --- | --- |
| `sharpurs --spago --main Main` | Sources resolved from the application's Spago workspace, compiled by mu. |
| `sharpurs --sources 'src/**/*.purs' --main Main` | Explicit sources/globs compiled by mu; repeat `--sources` for dependencies. |
| `sharpurs --from-corefn --main Main` | Existing TAST files in `--output` (default `output`). |
| `sharpurs --main Main` | Existing TAST when present; otherwise mu when `spago.yaml` exists, or file loading without a workspace. |

Explicit `--spago` or `--sources` selects mu even if `--from-corefn` is also
present. `--spago-test` includes workspace test sources; `--emit-tcorefn` writes
the typed frontend output. The [CLI contract](compiler.md#command-line-boundary)
describes argument validation.

The file-based path needs application output from the TAST-capable `purs`
fork. Its JSON preserves `dataDecls`, `classDecls` and expression types;
upstream untyped CoreFn is not a substitute. Keep the chosen compiler explicit
when running [fixture tests](testing.md#checkouts-and-tools).

## Repository map

- `src/` contains the compiler and adjacent JavaScript/Go host implementations.
- `test/Main.purs` is the `Test.Main` assertion suite configured by Spago.
- `tests/` contains executable suites, their shared helpers, maintained fixtures
  and the disposable `tests/runner/` workspace.
- `scripts/` owns compiler builds and generation comparisons; `tools/` owns
  fixture/native runners and the native compiler build.
- `bak/spago.d/fs/p/` contains active FFI fallback implementations used by
  `Sharpurs.Ffi`. Its name does not make it disposable.
- `docs/validation/` contains historical reports and JSON evidence. `todo.md`
  remains the active native-backend roadmap.

Build outputs and caches are ignored by Git. Test artifacts have separate
[ownership and retention rules](testing.md#workspace-ownership); inspect those
before cleaning a failed run. Start with [testing](testing.md) for daily checks,
[compiler internals](compiler.md) for code changes, and
[integration replay](integration.md) for complete qualification.
