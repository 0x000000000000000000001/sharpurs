<p align="center">
  <img src="assets/sharpurs-logo-badge.png" alt="sharpurs logo" height="80" />
</p>

<h1 align="center">🔷<br>sharpurs (WIP)</h1>

<p align="center">
  Compile PureScript to <strong>F#</strong> and <strong>.NET 8</strong> executables, with native <strong>F# &amp; C# FFI</strong>.
</p>

<p align="center">
  <strong>PureScript's type system</strong> and functional abstractions running natively on the <strong>.NET runtime</strong>.
</p>

<p align="center">
  <strong>Zero Node.js · Zero <a href="https://github.com/purescript/purescript"><code>purs</code></a> · Just .NET 8</strong>
</p>

---

> [!NOTE]
> **Experimental.** Under active development (currently tested on macOS arm64). Prebuilt releases are not published yet; build from source below.

`sharpurs` is an **autonomous native binary** embedding the [mu](https://github.com/0x000000000000000000001/mu) micro-compiler,
[`purescript-backend-optimizer`](https://github.com/aristanetworks/purescript-backend-optimizer), and F# codegen.
It emits a standard **`net8.0`** F# project (`Program.fsproj`, plus a C# library project when `.cs` FFI is present) ready for your **.NET 8 SDK** (`dotnet`).

## Quick start

Build `sharpurs` from source (see [checkout layout](docs/development.md#checkout-layout); requires [`gopurs`](https://github.com/0x000000000000000000001/gopurs) and Go for the native binary, or Node.js for the JS host):

```bash
git clone https://github.com/0x000000000000000000001/sharpurs.git && cd sharpurs
npm ci                      # Builds the JS host and downloads Spago dependencies
npm run build:native        # Builds bin/sharpurs-native; add bin/ to your PATH
```

In an existing [Spago](https://github.com/purescript/spago) project (using `sharpurs-*` ports in `spago.lock` or local `path:` overrides):

```bash
sharpurs --main Main
dotnet run --project output/Main/Program.fsproj -c Release
```

Keep your existing PureScript IDE/LSP setup (see [Editor and LSP](#editor-and-lsp)).

<a id="compiler-options"></a>
<a id="net-dependencies"></a>
<details>
<summary>Other build options, NuGet packages, or Node.js host</summary>

```bash
# Isolate caches and generated F#/C# in a custom build directory (default: output)
sharpurs --output build --main Main

# Compile from pre-generated TAST CoreFn instead of embedded mu
sharpurs --from-corefn --main Main

# Optional Node.js host instead of the native binary
npm ci && SHARPURS_JS=1 ./bin/sharpurs --help
```

- **NuGet & .NET references:** place `<PackageReference>` or `<ProjectReference>` items in `sharp.packages.props` beside `spago.yaml`.
- **Additional FFI directories:** pass `--ffi <dir>` to search extra native F#/C# folders.
- **All CLI flags:** run `sharpurs --help`.

</details>

## Performance

Lower is better. Measured on Apple M4 Pro (macOS arm64, .NET 8 Release, Node 24 / V8). Full results in [altbak.pub](https://github.com/0x000000000000000000001/altbak.pub).

### Runtime

**3.3× faster than `purs` JS. 2× faster than hand-written FP F#/C#.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-dark.svg?v=adfc6db1">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-light.svg?v=e4b8b1fd">
  <img alt="Runtime comparison: sharpurs vs C, F#/C# FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-light.svg?v=e4b8b1fd">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-ratio-c-dark.svg?v=570b274e">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-ratio-c-light.svg?v=f6a08857">
  <img alt="Runtime comparison ratio vs C (-O3): sharpurs vs C, F#/C# FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-ratio-c-light.svg?v=f6a08857">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-ratio-js-dark.svg?v=e80a087e">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-ratio-js-light.svg?v=4e5f74e6">
  <img alt="Runtime comparison ratio vs purs JS: sharpurs vs C, F#/C# FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-ratio-js-light.svg?v=4e5f74e6">
</picture>

<sub>Source table: [N benchmarks](https://github.com/0x000000000000000000001/altbak.pub#fc)</sub>

## Why sharpurs?

The .NET ecosystem pairs a mature runtime with first-class functional tooling in F# and broad library coverage in C# and NuGet. `sharpurs` brings PureScript's type system directly to .NET 8 without Node.js:

- **Fast .NET execution**: `3.3×` faster than `purs` JS and `2×` faster than hand-written FP F#/C#.
- **Typed F# codegen**: compiles PureScript ADTs, loops, and functions into readable F# modules rather than boxed JS-style closures.
- **Standard .NET 8 projects and NuGet**: emits a `net8.0` `Program.fsproj` (plus a C# library project when `.cs` FFI is present), with NuGet and project references configured via `sharp.packages.props`.
- **Native F# and C# FFI**: implement `foreign import` bindings in `.fs` or `.cs` files beside your `.purs` modules, backed by `sharpurs-*` standard library ports.
- **Zero Node.js, zero npm, zero `purs`**: just `sharpurs` and the `.NET 8` SDK.

## Guides

| I want to… | Read |
| --- | --- |
| Try a minimal example project | [Hello World repo](https://github.com/0x000000000000000000001/sharpurs-hello-world) |
| Write F# or C# FFI adapters | [FFI adapters](docs/compiler.md#inside-the-ffi-adapters) |
| Look up CLI flags (`--main`, `--output`, `--ffi`, …) | Run `sharpurs --help` · [CLI contract](docs/compiler.md#command-line-boundary) |
| Understand generated outputs & filesystem rules | [Project outputs](docs/compiler.md#project-outputs-and-filesystem-errors) |
| Build the compiler and choose its frontend | [Development setup](docs/development.md) |
| Understand the compiler internals & test suite | [Compiler guide](docs/compiler.md) · [Testing](docs/testing.md) · [All docs](docs/index.md) |

## Editor and LSP

`sharpurs` does not replace your editor's LSP. Keep using [`purescript-language-server`](https://github.com/nwolverson/purescript-language-server) (`purs ide`) or `purescript-analyzer` (`iris`) in VS Code, Cursor, Neovim, Emacs, Helix, or Zed.

- **F#/C#-only FFI projects (no `.js` files):** set `"purescript.codegenTargets": ["corefn"]` in your editor's LSP settings (for example `.vscode/settings.json`). This stops `purs ide` from requiring `.js` FFI modules; `sharpurs` ignores upstream non-TAST `corefn.json` files automatically so both tools coexist cleanly in `output/` (or pass `--output <dir>` to isolate generated files and caches).
- **Build from your editor:** wire `sharpurs` directly as your LSP build command (`sharpurs` emits `purs`-compatible `--json-errors` diagnostics):

```json
{
  "purescript.codegenTargets": ["corefn"],
  "purescript.buildCommand": "sharpurs --json-errors --main Main"
}
```

## Development

```bash
npm run build:native   # Rebuild the native host (mu + PBO + sharpurs via gopurs)
npm run build          # Rebuild the Node.js host (bin/sharpurs.js)
npm test               # Build, assertions and compiler suites
./bin/test             # Language fixtures
./bin/modtest          # Sibling native-library suites
```

Contributions are very welcome (**AI-assisted contributions accepted**). See [development setup](docs/development.md), [compiler guide](docs/compiler.md)
and [testing](docs/testing.md). Full qualification and historical evidence live
in [integration replay](docs/integration.md).

## Credits and license

Built on [mu](https://github.com/0x000000000000000000001/mu) and [Arista's purescript-backend-optimizer](https://github.com/aristanetworks/purescript-backend-optimizer), compiled natively with [gopurs](https://github.com/0x000000000000000000001/gopurs), inspired by [purescript-native](https://github.com/andyarvanitis/purescript-native).

[MIT license](LICENSE)
