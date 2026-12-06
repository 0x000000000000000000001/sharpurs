# Integration replay and historical evidence

Use this guide for complete application/library qualification and retained
comparisons. For everyday compiler checks, start with [testing](testing.md).
The dated inventories below describe their recorded validation cycles; capture
the current test list and source revisions for each new run.

## Full integration replay

### Pin the run before building

Create a fresh evidence directory and record the compiler/dependency revisions,
working-tree status, source hashes, lockfiles, executable paths/versions and the
self-contained current compiler bundle. Include uncommitted maintained inputs.
Record application target links and the bytes/mtimes of the caches and working
outputs being preserved. Native wrappers create their private copies automatically;
application compilation uses isolated output directories.

The cycle-3 inventory through C07 is **23 focused suites**, **49 PureScript assertions**,
**359 active CLI fixtures**, **seven exclusions** and **19 native test modules**.
The complete aggregate therefore has **27 steps**: build, bundle, PureScript
assertions, the 23 suites, and one sequential CLI-fixture selection. Capture the
actual inventories from `package.json`, `tests/passing/`, `bin/test` and
`bin/modtest --list`; compare the executed names and exclusions, not just totals.
Relative to M11, the five additional suites are `fixture-support`, `cli`,
`project`, `names` and `adt-lowering`; the vendored CLI/native inventories are the
same. C01–C05 expanded the existing `tools` suite from 22 to **101 checks** and
`fixture-support` from eight to **46 checks** without adding aggregate suite names.
The [C07 inventory](validation/c07-2026-10-06.md) records these inputs; C08 must
capture their final executed inventories. A future added or removed case should
appear explicitly in the run report.

### Compiler and native libraries

```bash
# From the compiler root, with the toolchain selected as above.
npm test -- --all-fixtures --artifacts /absolute/path/to/new-check-report
./bin/modtest --list
./bin/modtest --all
```

`bin/modtest` selects sibling `sharpurs-*` directories containing an executable
`bin/test` and runs their scripts sequentially. The 19 native wrappers delegate to
[`tools/native-test-runner.mjs`](../tools/native-test-runner.mjs), which owns a
unique temporary workspace for each invocation:

- `layout/` contains private copies of the available `sharpurs-*` sibling inputs,
  retaining their names and local dependency paths. Untracked maintained sources,
  native FFI and `spago.d` inputs are included. Symlinks are materialized as private
  copies. Git metadata, npm dependencies, `.spago`, `.cache`, `.purmeta`, generated
  output trees and `.sharpurs-cache.json` are excluded from the snapshot.
- The selected module's private `spago.yaml` is copied from `spago.sharp.yaml`,
  then `spago.fs.yaml`, then its existing `spago.yaml`, in that priority order.
  The original profile (including a link or absence), lockfile and caches retain
  their original bytes and mtimes on success, failure and handled interruption.
- `layout/sharpurs` contains the current compiler wrapper/bundle and its `bak`
  native overrides. The three phases remain `spago build`, Sharpurs generation
  with `--from-corefn --main Test.Main`, and `dotnet run -c Release -v q --nologo --project …`.
  The runner verifies the typed CoreFn payload before backend generation.
  F# projects take precedence over C# projects; each phase requires the preceding
  phase to succeed. Output, dependency downloads, optimizer caches and .NET build
  products local to the checkout all belong to this private layout. Installed
  tools continue to use their normal user-level package caches.
- A native `./bin/test -c` (or `--clean`) rebuilds a **private compiler** first,
  using the shared build/bundle steps and copies of the compiler sources and
  local dependencies resolved from its lockfile, including shared PBO and mu. `./bin/modtest -c` retains its
  one-time rebuild of the **installed compiler**, then invokes the selected
  modules with that bundle. Native builds accept `SPAGO` and `DOTNET` executable
  overrides and use the shared repository-local tool environment.

Successful temporary workspaces are removed. On failure or interruption, the
printed workspace retains its inputs, generated files and `results.json` with
commands, working directories, phase results and diagnostics. Set
`SHARPURS_NATIVE_ARTIFACTS` to an evidence parent directory outside the checkouts
to retain successful workspaces too; every module creates a unique child there.
Subprocess output remains live on stdout/stderr, so redirect the public command
to a log when retaining a complete replay:

```bash
# Bounded replay from the compiler root; retain this printed evidence directory.
EVIDENCE=$(mktemp -d "${TMPDIR:-/tmp}/sharpurs-native-replay.XXXXXX")
printf '%s\n' "$EVIDENCE"
SHARPURS_NATIVE_ARTIFACTS="$EVIDENCE/workspaces" \
  ./bin/modtest partial > "$EVIDENCE/partial.log" 2>&1
```

The selected module list, library source hashes and final exit code identify the
tested scope. `--skip-before NAME` resumes inclusively after a diagnosed failure;
`./bin/modtest --skip-before=partial --list` previews the remaining names without
building. Explicit names keep their supplied order and accept the `sharpurs-`
prefix; no names or `--all` selects the full sorted inventory. Retain both the
failed attempt and the successful resume when qualifying that complete inventory.
Remove a retained workspace explicitly after investigating it. Cleanup/reporting
errors return failure even when all compilation/runtime phases passed.

`modtest` keeps child stdin/stdout/stderr inherited for live output and prints
`[PASS]` after each successful module and the optional one-time compiler build.
The native `aff` module publishes assertion failures raised inside `runAff_`
continuations through the process exit code, so a printed failure cannot be
reported as `[PASS]`.
`--list` and help execute no build or module, including with `-c`. Selection/usage
errors exit 2; a failed command or child signal exits 1 and stops later modules;
handled SIGINT/SIGTERM exit 130/143.
[`runProcess`](../scripts/support/process.mjs) owns the process group used by
both `modtest` and the aggregate's `runLogged` file-output adapter. It forwards the
requested interruption signal, escalates to SIGKILL after two seconds if the child
remains active, and kills remaining group descendants when cancellation closes the
direct child. `modtest` grants a native runner five seconds so its inner process
owner can finish that two-second cancellation and write its report. An already-aborted
step launches no command. `runLogged` retains
complete stdout/stderr in its file alongside the structured command, exit/signal,
error, timeout and cancellation result.

After the aggregate, compare the runner's `.purmeta` existence, file inventory,
contents and nanosecond mtimes with the pre-run snapshot. An initially absent
cache must remain absent. Recheck the original library inputs after `modtest`.

### Application integration: b8x `Test.Main`

Prepare an isolated application workspace with freshly compiled typed input,
the native dependency/override paths and `sharp.packages.props`. Use the
application's Sharpurs dependency profile to resolve the source files, then send
`purs compile --codegen corefn --output /path/to/isolated/output` to the isolated
destination. The application's active target links remain an independent profile.

From that prepared workspace:

```bash
/absolute/path/to/sharpurs/bin/sharpurs --main Test.Main
dotnet build output/Main/Program.fsproj -c Release --nologo -p:NuGetAudit=false
dotnet output/Main/bin/Release/net8.0/Program.dll
```

The PostgreSQL integration uses Npgsql **8.0.7** through the application's package
fragment. Its FFI reads `POSTGRES_HOST`, `POSTGRES_HOST_STORE`,
`POSTGRES_HOST_STORE_LOCK`, `POSTGRES_HOST_EDGE`, `POSTGRES_PORT`,
`POSTGRES_DB_STORE`, `POSTGRES_DB_EDGE`, `POSTGRES_USER` and `POSTGRES_PASSWORD`.
Set these for the test services; the host replay uses the published PostgreSQL
port and the `store`/`edge` root databases. RabbitMQ configuration uses
`RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USER` and `RABBITMQ_PASS`.

Require both a zero process exit code and the expected **286/286** summary in
**ten successive fresh processes**, recording the same Release assembly hash and
a separate complete log for each execution. Finish this application series before
replaying the benchmark entrypoint.
The fixtures own creation, connection teardown and deletion of their temporary
databases. Check their database selector before and after execution:

```bash
docker exec "$POSTGRES_CONTAINER" sh -lc \
  'exec psql -U "$POSTGRES_USER" -d postgres -Atc "$1"' sh \
  "SELECT datname FROM pg_database WHERE datname LIKE 'store_test_%' OR datname LIKE 'edge_test_%' ORDER BY datname"
```

The qualified baseline has an empty result before the series and after **every**
run, including a failed process. Retain the observed names if cleanup fails so they
can be attributed to the failing execution. Recheck source/typed-input hashes,
original output/cache contents and mtimes, and application target links afterward.

### Benchmark results

The reference CPU workloads live in `altbak.pub-sharpurs` and run through its real
`App.main`. Compile that entrypoint's source dependencies with the TAST toolchain,
generate with `--main App`, build the .NET project, and execute its DLL in **three
successive fresh processes**. Keep the existing workload sources, warm-ups, result consumption and
measurement driver intact.

Compare all **14 output values, names and their order** with the archived reference
at `scratch/sharpurs-thunk-native-20260909/expected-output.log`. Also check that the
displayed total agrees with the sum of the individual scores within their printed
rounding precision. Source, typed-input and assembly hashes identify the executed
program. A result-validation replay establishes output preservation; a timing
comparison additionally needs identical workloads, separate processes and all
builds completed before the measurement series. Record the protocol before
execution: entrypoint, immutable source/input/assembly identities, reference
outputs, repetition count and total-rounding check. For a timing comparison,
also define the before/after versions, process order and aggregation in advance.

### Close with checked evidence

Retain commands, exit codes, complete logs, compiler and application diagnostics,
source/input/output manifests, generation comparisons and assembly hashes. Link a
human-readable report to a machine-readable summary and a durable archive with a
SHA-256 checksum; verify every archive member against its recorded bytes. A final
source/cache check ties the results to the actual validated inputs. Record failed
attempts and their diagnosed retries alongside the successful evidence.

The [H07 cycle-2 report](validation/h07-2026-10-03.md) records the complete
qualification, including the diagnosed disk-exhaustion failure, inclusive CLI
recovery, requested cleanup and attributed external application change. The
[M11 replay report](validation/m11-2026-10-02.md) remains the first-cycle reference.

## Cycle-3 validation evidence

Each report identifies its starting sources, verification scope, failures/retries
and preserved inputs. Archive paths are relative to the documented sibling layout.
C08 completes the cycle on the final sources; the historical C01–C07 archives were
removed from this workspace before C08, which records the missing-reference inventory.

| Pass | Qualification | Report and summary | Durable evidence |
| --- | --- | --- | --- |
| C01 | CLI workspace lifecycle | [Report](validation/c01-2026-10-05.md), [JSON](validation/c01-validation.json) | [Archive](../../validation/c01-2026-10-05.tar.gz), [SHA-256](../../validation/c01-2026-10-05.sha256) |
| C02 | Shared subprocess ownership | [Report](validation/c02-2026-10-05.md), [JSON](validation/c02-validation.json) | [Archive](../../validation/c02-2026-10-05.tar.gz), [SHA-256](../../validation/c02-2026-10-05.sha256) |
| C03 | Private native-library layouts | [Report](validation/c03-2026-10-06.md), [JSON](validation/c03-validation.json) | [Archive](../../validation/c03-2026-10-06.tar.gz), [SHA-256](../../validation/c03-2026-10-06.sha256) |
| C04 | Deterministic fixture dependencies | [Report](validation/c04-2026-10-06.md), [JSON](validation/c04-validation.json) | [Archive](../../validation/c04-2026-10-06.tar.gz), [SHA-256](../../validation/c04-2026-10-06.sha256) |
| C05 | Shared focused-suite mechanics | [Report](validation/c05-2026-10-06.md), [JSON](validation/c05-validation.json) | [Archive](../../validation/c05-2026-10-06.tar.gz), [SHA-256](../../validation/c05-2026-10-06.sha256) |
| C06 | Optimized boxed templates | [Report](validation/c06-2026-10-06.md), [JSON](validation/c06-validation.json) | [Archive](../../validation/c06-2026-10-06.tar.gz), [SHA-256](../../validation/c06-2026-10-06.sha256) |
| C07 | Residual inventory and public guides | [Report](validation/c07-2026-10-06.md), [JSON](validation/c07-validation.json) | [Archive](../../validation/c07-2026-10-06.tar.gz), [SHA-256](../../validation/c07-2026-10-06.sha256) |
| C08 | Final integration and cycle closure | [Report](validation/c08-2026-10-19.md), [JSON](validation/c08-validation.json) | [Archive](../../validation/c08-2026-10-19.tar.gz), [SHA-256](../../validation/c08-2026-10-19.sha256) |
