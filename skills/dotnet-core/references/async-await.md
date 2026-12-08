---
title: Async/await in .NET
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/
  - https://learn.microsoft.com/dotnet/standard/asynchronous-programming-patterns/task-based-asynchronous-pattern-tap
license: CC-BY-4.0
---

# Async/await

## The contract

- An async method returns `Task`, `Task<T>`, `ValueTask`, `ValueTask<T>` - or
  `void` only for event handlers.
- Exceptions are captured in the returned task (after the first await), not
  thrown synchronously.
- `CancellationToken` is cooperative: you must pass it to every downstream
  call that accepts one.

## Never block on async work

```csharp
// WRONG: can deadlock and always ties up a thread
var data = client.GetStringAsync(url).Result;

// RIGHT
var data = await client.GetStringAsync(url, ct);
```

`.Result` and `.Wait()` deadlock under a `SynchronizationContext` (MAUI, WPF,
WinForms). In ASP.NET Core there is no context, but blocking still causes
thread-pool starvation under load.

## async void

Only for event handlers. Exceptions from `async void` crash the process and
cannot be awaited. Everywhere else use `async Task`.

## ConfigureAwait

- Library code: `.ConfigureAwait(false)` when the continuation does not need
  the caller's context.
- ASP.NET Core app code: no context, so it is unnecessary.
- MAUI/desktop: do NOT discard the context if you touch UI after the await.

## ValueTask

Use it when the result is frequently synchronous (cached) and the method is on
a hot path:

- await it exactly once;
- never store it or read `.Result`;
- call `.AsTask()` if you need multiple waits.

## Cancellation and timeouts

```csharp
using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
cts.CancelAfter(TimeSpan.FromSeconds(5));
await httpClient.GetAsync(url, cts.Token);
```

## Parallelism

- `Task.WhenAll` for independent I/O. `await` rethrows only the first
  exception: inspect every task when you need all errors.
- `Parallel.ForEachAsync` with `MaxDegreeOfParallelism` for bounded CPU work.
- `SemaphoreSlim` or `Channel<T>` to bound concurrency.
- `Task.Run` is for CPU-bound work only - never to wrap synchronous I/O.

## Pitfalls

| Symptom | Cause |
| --- | --- |
| UI freezes then deadlocks | blocking on a task that needs the context |
| thread-pool starvation | blocking calls under load |
| lost fire-and-forget | `_ = Task.Run(...)` without error handling |
| subtle corruption | awaiting the same `ValueTask` twice |

## Sources

- Microsoft Learn: [Asynchronous programming with async and await](https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/)
- Microsoft Learn: [Task-based asynchronous pattern (TAP)](https://learn.microsoft.com/dotnet/standard/asynchronous-programming-patterns/task-based-asynchronous-pattern-tap)
