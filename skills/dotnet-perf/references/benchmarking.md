---
title: Benchmarking .NET code
skill: dotnet-perf
tech:
  - performance
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/advanced-topics/performance/
  - https://learn.microsoft.com/dotnet/core/diagnostics/event-counter-perf
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters
  - https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime
license: CC-BY-4.0
---

# Benchmarking .NET code

> Destilado de la documentación oficial con atribución (CC BY 4.0).

A benchmark answers one question: *is version B better than version A on this
machine, for this workload?* Without a recorded baseline and a comparison, a
number in nanoseconds means nothing.

## Measure first

Microsoft's performance guidance is explicit: before changing code to improve
performance, measure a baseline, analyze it to find the bottleneck, and after
every change measure again to confirm a positive impact. The same rule applies
to whole applications: use [dotnet-counters](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters)
to see CPU, allocation rate, GC counts and heap size before profiling.

## BenchmarkDotNet

BenchmarkDotNet (NuGet package `BenchmarkDotNet`) is the de facto
micro-benchmark harness for .NET. It runs each benchmark case in a separate
process, does pilot and warmup iterations, chooses the number of iterations,
runs them, and reports statistics. Do not hand-roll a `Stopwatch` loop unless
the benchmark is a one-off sanity check.

Minimal project: a console app referencing the code under test.

```csharp
using BenchmarkDotNet.Attributes;
using BenchmarkDotNet.Running;

[MemoryDiagnoser]          // adds Gen0/Gen1/Gen2 and Allocated columns
[ShortRunJob]              // fewer iterations, for inner-loop development
public class ParseBenchmarks
{
    private string _input = "12345";

    [GlobalSetup]
    public void Setup() => _input = new string('1', 32);

    [Benchmark(Baseline = true)]
    public int Parse() => int.Parse(_input);

    [Benchmark]
    public int TryParse() => int.TryParse(_input, out var value) ? value : 0;
}

// Program.cs
BenchmarkRunner.Run<ParseBenchmarks>();
```

Run it in Release configuration (`dotnet run -c Release`). Debug builds are
not representative: the JIT disables optimizations and adds checks.

### Attributes you will use

| Attribute | Effect |
| --- | --- |
| `[Benchmark]` | Marks a measured method; return values are consumed so the call is not optimized away |
| `[Benchmark(Baseline = true)]` | Fixes the reference row: the `Ratio` column is relative to it |
| `[Params(128, 1024)]` | Runs the method once per parameter value |
| `[GlobalSetup]` / `[GlobalCleanup]` | Initialization per benchmark case, outside the measured region |
| `[IterationSetup]` / `[IterationCleanup]` | Per-iteration work; use only when the benchmark needs a fresh state |
| `[MemoryDiagnoser]` | Allocations per operation and GC counts |
| `[Arguments("abc")]` | Argument values instead of a field |
| `[BenchmarkCategory("IO")]` | Filters which benchmarks run |

### Jobs

A *job* is one environment and configuration of a benchmark run: runtime
(.NET 10, .NET 11, ...), toolchain, platform (x64, arm64), JIT settings, launch
count, warmup count, iteration count and invocation count. Attributes are
shortcuts:

- `[SimpleJob]`, `[ShortRunJob]`, `[MediumRunJob]`, `[LongRunJob]`,
  `[DryJob]`: increasing or decreasing amounts of measurement.
- A runtime attribute per target framework lets you compare the same code on
  several runtimes in one run.
- For anything unusual (custom environment variables, different JIT modes,
  multiple configurations) compose a manual `Job` with `Job.Dry`,
  `Job.ShortRun`, `Job.MediumRun`, `Job.LongRun`, `Job.Default` and the
  `With*` builders, then add `[Config]` to the benchmark class.

Keep jobs small while iterating (`[ShortRunJob]` or a manual job with few
iterations) and run the full default job before trusting a regression.

### Diagnosers

Diagnosers add columns or artifacts to a run:

- `[MemoryDiagnoser]`: allocated bytes and generation counts. Almost always
  worth it.
- `[ThreadingDiagnoser]`: thread pool counters and lock contention.
- `[ExceptionDiagnoser]`: exceptions thrown per operation.
- `[EtwProfiler]`, `[ConcurrencyVisualizerProfiler]`: collect profiles you can
  open in PerfView or Visual Studio.
- Visual Studio adds diagnosers for CPU usage, .NET counters, events, file I/O
  and database operations that export a `.diagsession` file.

Diagnosers cost time and can perturb short benchmarks; enable the one that
answers your question, not all of them.

## Methodology

### Warmup

The first invocation of a method is not the steady state: the JIT compiles it
(tier 0), tiered compilation later recompiles it optimized (tier 1), static
constructors run, and thread pool or caches grow. Warmup iterations absorb
that. BenchmarkDotNet does a pilot phase to estimate the operation time and
then warmup iterations before the measured ones; `dotnet.jit.compiled_methods`
in [runtime metrics](https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime)
makes the JIT activity visible if you need to confirm it.

### Statistics

BenchmarkDotNet reports `Mean`, `Error` (the half-width of the confidence
interval for the mean), `StdDev`, `Median`, `Min`, `Max`, `Ratio` and
`RatioSD`. Read them together:

- A difference smaller than the error/standard deviation is noise.
- Use `Ratio` against `Baseline = true` instead of comparing absolute numbers
  from different runs.
- A high `StdDev` usually means environment noise (other processes, power
  management, virtualization) or a benchmark with non-deterministic work.
- Report the distribution (median and percentiles) when the metric is latency
  and outliers matter.

### Environment

Pin as much as possible: the SDK (`global.json`), the OS, the CPU model,
Release build, no debugger, no other heavy processes, plugged-in power. For
absolute numbers, run on the same machine; for regressions, run before and
after in the same session. Containers and shared CI agents add noise: treat
small differences there as inconclusive.

### Micro-benchmark traps

1. **Dead code elimination.** If the result is unused, the JIT can remove the
   whole call. Return the value, accumulate it in a field, or use the
   `Consumer` the harness provides.
2. **Constant folding.** A literal input is computed at JIT time. Feed inputs
   from fields set in `[GlobalSetup]`.
3. **Measuring setup.** Open connections, parse files or allocate fixtures
   outside the `[Benchmark]` method.
4. **Too little work.** A method that takes nanoseconds is dominated by timer
   resolution and loop overhead; the harness runs many invocations per
   iteration for this reason.
5. **Async overhead.** `async` methods are supported (`Task`/`ValueTask`
   returning benchmarks are measured to completion), but a benchmark of an
   `async` method measures the state machine too: that is usually what you
   want at the call-site level, not when you only care about the inner loop.
6. **Concurrency.** A benchmark measures a method, not a server. Thread pool
   behavior, contention and throughput need a load test or a running app with
   counters, not `[Benchmark]`.

## Comparing before and after

1. Keep both implementations in the same project and run them in the same
   benchmark session.
2. Mark the old one `[Benchmark(Baseline = true)]`.
3. Compare `Ratio` and the allocation columns, not just `Mean`.
4. Repeat the run: if the improvement does not survive a second run, it is not
   an improvement.
5. Record the result (Markdown export is produced under
   `BenchmarkDotNet.Artifacts`) next to the change or in the PR.

For a library, keep the benchmark project in the repository so the comparison
is repeatable, and fail CI only on measurements stable enough to gate.

## Process-level measurement

Micro-benchmarks optimize a method; counters and traces optimize a program.

```bash
dotnet-counters monitor --process-id 1234 --counters System.Runtime
dotnet-counters collect --process-id 1234 --format json -o counters.json
```

`System.Runtime` exposes CPU time, allocation totals, GC collection counts,
GC pause time, heap sizes and thread pool metrics (see
[runtime metrics](https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime)).
For high-frequency events, the EventCounters guidance applies: logging every
event is too expensive, so aggregate statistics in-process and emit them
periodically (that is what
[EventCounter](https://learn.microsoft.com/dotnet/core/diagnostics/event-counter-perf)
does).

## Checklist

- [ ] Scenario, metric and baseline written down.
- [ ] Release build, pinned SDK, quiet machine.
- [ ] Benchmark in the repository, baseline row marked.
- [ ] Error/StdDev checked; improvement reproduced twice.
- [ ] Allocations checked, not only time.
- [ ] Counters or trace confirm the gain in the real app.

## Sources

- Microsoft Learn: [Avoid memory allocations and data copies](https://learn.microsoft.com/dotnet/csharp/advanced-topics/performance/)
- Microsoft Learn: [Measure performance using EventCounters in .NET](https://learn.microsoft.com/dotnet/core/diagnostics/event-counter-perf)
- Microsoft Learn: [dotnet-counters diagnostic tool](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters)
- Microsoft Learn: [.NET runtime metrics](https://learn.microsoft.com/dotnet/core/diagnostics/built-in-metrics-runtime)
