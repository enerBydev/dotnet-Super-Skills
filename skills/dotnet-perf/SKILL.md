---
name: dotnet-perf
description: >
  .NET performance engineering: benchmarking with BenchmarkDotNet, profiling
  with dotnet-counters, dotnet-trace, dotnet-dump and dotnet-gcdump, EventPipe
  and OpenTelemetry, allocation reduction (Span, ArrayPool, structs, boxing)
  and garbage collector tuning (workstation/server, background GC, LOH). Úsala
  para medir y optimizar rendimiento: benchmarks, baseline, allocations, CPU
  alto, pausas de GC, profiling, flame graphs, dotnet-trace, dotnet-counters y
  tuning del recolector.
metadata:
  tech:
    - performance
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Performance

## When to use

- Something is slow, allocates too much or pauses: measure, profile, fix,
  re-measure.
- Writing benchmarks or regression gates for a hot path or a library.
- High CPU, memory growth, GC pauses, LOH churn, thread pool starvation.
- Choosing GC mode or memory settings for a service or a container.
- Reading counters, traces, dumps or flame graphs.

Not here: slow EF Core queries (load `dotnet-efcore`), async/DI lifetime bugs
(`dotnet-core`), test-framework setup (`dotnet-testing`).

## Checklist

1. Reproduce with a realistic workload. Write down the scenario and the metric
   (latency, throughput, allocated bytes) before touching code.
2. Record a baseline: same machine, same configuration, Release build, no
   debugger attached. Keep the number.
3. Locate the cost: `dotnet-counters` first, `dotnet-trace` for the hot path,
   `dotnet-gcdump`/`dotnet-dump` for memory.
4. Change one thing, re-run the same measurement and compare distributions,
   not a single run.
5. Verify with the same counters or benchmark and check for regressions
   elsewhere.
6. Remove temporary instrumentation or leave it behind a flag before shipping.

## References

| File | Load when |
| --- | --- |
| [references/benchmarking.md](references/benchmarking.md) | Writing or running benchmarks, BenchmarkDotNet, comparing before/after |
| [references/profiling-diagnostics.md](references/profiling-diagnostics.md) | Counters, traces, dumps, gcdump, EventPipe, OpenTelemetry, flame graphs |
| [references/allocations-and-gc.md](references/allocations-and-gc.md) | Allocation hotspots, Span/ArrayPool/pooling, GC modes, LOH |

## Golden rules

- No optimization without a measurement: profile or benchmark first.
- Release only: Debug builds change inlining, bounds checks and allocations.
- Optimize the hot path; cold code does not need cleverness.
- Fewer allocations usually beat micro-tricks: GC cost grows with allocation
  and survival volume.
- GC mode is a deployment setting, not a fix for a leak.
- Pooling retains memory: adopt `ArrayPool`/`ObjectPool` only with data.
- Do not call `GC.Collect()` in application code.
- A benchmark that cannot fail (no baseline, no comparison) is a demo.
