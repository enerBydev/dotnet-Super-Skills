---
name: dotnet-core
description: >
  Core .NET and C# knowledge: async/await, Task and ValueTask, dependency injection
  lifetimes, options pattern, hosting, configuration, logging, LINQ and HttpClient.
  Advanced C# language features (nullable flow analysis, records, pattern matching,
  primary constructors, collection expressions), Span<T> and Memory<T>, generics and
  generic math, source generators, and managed memory/GC basics.
  Úsala para código C# de librería o consola, deadlocks async, ciclos de vida DI,
  IOptions, thread pool starvation y problemas de rendimiento del BCL; también para
  rasgos avanzados de C#, Span y Memory, genéricos, generadores de código fuente,
  records, patrones y memoria administrada.
metadata:
  tech:
    - dotnet-core
    - csharp
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# .NET core (C#, BCL, DI, hosting)

## When to use

- Async/await correctness, deadlocks, cancellation, parallelism.
- DI registration, lifetimes and the options pattern.
- Generic host, configuration, logging, background services.
- LINQ, collections, HttpClient and common BCL performance issues.

For web-specific concerns (middleware, endpoints, auth model binding) load
`dotnet-aspnetcore`; for database queries load `dotnet-efcore`.

## Checklist before proposing code

1. Target framework known? Many "better" APIs only exist in newer TFMs.
2. Is the method on a hot path? Then consider allocations (`ValueTask`,
   `Span<T>`, `ArrayPool<T>`) - but only measure first.
3. Does it do I/O? Then it must be async and accept a `CancellationToken`.
4. Is a service resolved from DI? Check the lifetime graph for captive
   dependencies before shipping.

## References

| File | Load when |
| --- | --- |
| [references/async-await.md](references/async-await.md) | Deadlocks, `async void`, `ValueTask`, cancellation, parallelism |
| [references/dependency-injection.md](references/dependency-injection.md) | Lifetimes, `IOptions`, keyed services, `IHttpClientFactory`, scopes |
| [references/hosting-configuration-logging.md](references/hosting-configuration-logging.md) | Generic host, configuration precedence, options validation, logging, graceful shutdown |
| [references/linq.md](references/linq.md) | Deferred execution, `IQueryable`, `Any` vs `Count`, grouping, projection, N+1 |

| [references/csharp-language-features.md](references/csharp-language-features.md) | Nullable flow analysis, records, pattern matching, primary constructors, collection expressions |
| [references/spans-and-memory.md](references/spans-and-memory.md) | `Span<T>` vs `Memory<T>`, `ref struct` rules, `stackalloc`, span parsing, async boundaries, `IMemoryOwner<T>` |
| [references/generics.md](references/generics.md) | Constraints, variance, generic math, type inference |
| [references/source-generators.md](references/source-generators.md) | Generator vs analyzer, `IIncrementalGenerator`, `[GeneratedRegex]`, `JsonSerializerContext`, `[LoggerMessage]` |
| [references/memory-management.md](references/memory-management.md) | GC generations and roots, finalizers vs `IDisposable`, `WeakReference<T>`, `GC.KeepAlive` |

## Golden rules

- Never block on async code (`.Result`, `.Wait()`); it deadlocks under a
  `SynchronizationContext` and starves the thread pool.
- Every public async API takes a `CancellationToken` and passes it through.
- Do not capture scoped services in singletons.
- Validate options at startup, not on first request.
