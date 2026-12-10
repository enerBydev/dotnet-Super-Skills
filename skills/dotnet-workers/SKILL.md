---
name: dotnet-workers
description: >
  Background processing in .NET: Worker Service, BackgroundService and
  IHostedService lifetimes, graceful shutdown, queue workers with Channel<T>,
  PeriodicTimer scheduling with TimeProvider, and deployment as Windows
  service, systemd unit or container. Úsala para tareas en segundo plano,
  servicios hospedados, colas de trabajo, procesamiento por lotes y jobs
  periódicos.
metadata:
  tech:
    - dotnet-core
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Background workers

## When to use

- Long-running background processing: a new Worker Service, a
  `BackgroundService` or a custom `IHostedService`.
- Consuming an in-process queue or `Channel<T>`: bounded capacity,
  backpressure, several consumers.
- Recurring jobs: `PeriodicTimer`, `TimeProvider`, batch processing.
- Hosting concerns: graceful shutdown, cancellation, exception behavior,
  scoped DI from a singleton.
- Deployment as a Windows service, a systemd service or a container; health
  checks and observability.

For DI lifetimes, options and logging fundamentals load `dotnet-core`; for an
HTTP health endpoint or a web host load `dotnet-aspnetcore`; for durable work
queues keep the worker here and treat the broker client as infrastructure (no
dedicated skill yet).

## Checklist

1. **Lifetime**: hosted services are singletons - resolve scoped work through
   `IServiceScopeFactory`, one scope per unit of work.
2. **Cancellation**: accept the token, pass it to every await, and don't
   swallow `OperationCanceledException` unless shutdown caused it.
3. **Errors**: catch per iteration. Since .NET 6 an unhandled exception in
   `ExecuteAsync` stops the host by default.
4. **Shutdown**: keep work inside `ShutdownTimeout`, drain in-flight items,
   and call `base.StopAsync`.
5. **Scaling**: bound the queue before adding consumers, and make handlers
   idempotent.
6. **Deployment**: pick the host for the platform (`AddWindowsService`,
   `AddSystemd`, container) and expose health plus telemetry.

## References

| File | Load when |
| --- | --- |
| [references/background-services.md](references/background-services.md) | `BackgroundService` vs `IHostedService`, lifecycle, graceful shutdown, exceptions, scoped DI |
| [references/queues-and-channels.md](references/queues-and-channels.md) | `Channel<T>` queues, bounded capacity, backpressure, idempotency, poison messages |
| [references/scheduling-and-deployment.md](references/scheduling-and-deployment.md) | `PeriodicTimer`, `TimeProvider`, Worker template, Windows/systemd/container, health checks and telemetry |

## Golden rules

- Never do long work before the first `await` in `ExecuteAsync`: it delays host
  startup.
- Always honor the stopping token; a worker that ignores it blocks shutdown
  until the timeout.
- A hosted service is a singleton: no scoped services in its constructor.
- Bound every in-memory queue; unbounded queues turn overload into OOM.
- Make work items idempotent: retries and crashes deliver the same item twice.
- Log structured properties (worker, job id, attempt) and emit a counter per
  outcome.
