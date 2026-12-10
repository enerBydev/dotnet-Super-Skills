---
title: Hosted services and BackgroundService
skill: dotnet-workers
tech:
  - dotnet-core
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/extensions/workers
  - https://learn.microsoft.com/dotnet/core/extensions/generic-host
  - https://learn.microsoft.com/dotnet/core/extensions/timer-service
  - https://learn.microsoft.com/dotnet/core/extensions/scoped-service
  - https://learn.microsoft.com/dotnet/core/compatibility/core-libraries/6.0/hosting-exception-handling
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundservice
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundservice.startasync
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.ihostedlifecycleservice
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions.shutdowntimeout
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundserviceexceptionbehavior
license: CC-BY-4.0
---

# Hosted services and BackgroundService

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## IHostedService vs BackgroundService

| Type | You implement | Use when |
| --- | --- | --- |
| `IHostedService` | `StartAsync` and `StopAsync` | You need full control of startup/shutdown, timers, or resources with a custom lifetime |
| `BackgroundService` | `ExecuteAsync(CancellationToken)` | Default choice for a long-running loop: it implements `IHostedService` and exposes the running task as `ExecuteTask` |

- Both are registered with `AddHostedService<T>()`, which registers the
  implementation as a **singleton**.
- The host calls `StartAsync` on every hosted service at startup and
  `StopAsync` on shutdown. In a Worker Service, `BackgroundService.ExecuteAsync`
  is what actually runs.
- `IHostedLifecycleService` (optional) adds `StartingAsync`, `StartedAsync`,
  `StoppingAsync` and `StoppedAsync` around the classic pair.

Lifecycle order documented by the generic host:

1. Startup: `StartingAsync` -> `StartAsync` -> `StartedAsync` -> `ApplicationStarted`.
2. Shutdown: `ApplicationStopping` -> `StoppingAsync` -> `StopAsync` -> `StoppedAsync` -> `ApplicationStopped`.

`HostOptions.ServicesStartConcurrently` and `ServicesStopConcurrently`
control whether registered services run these phases concurrently or
sequentially.

## ExecuteAsync and StopAsync

```csharp
public sealed class CleanupWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<CleanupWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield(); // let host startup complete before heavy work

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using AsyncServiceScope scope = scopeFactory.CreateAsyncScope();
                var cleaner = scope.ServiceProvider.GetRequiredService<ICleaner>();
                await cleaner.RunOnceAsync(stoppingToken);
                await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break; // expected during shutdown
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Cleanup iteration failed");
                await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);
            }
        }
    }
}
```

- `ExecuteAsync` is invoked from `StartAsync`; its synchronous part runs
  before the host finishes starting, so yield early.
- The token is canceled when the host begins stopping. Pass it to every
  `await` so shutdown is prompt.
- `StopAsync` cancels that token and waits for the `ExecuteAsync` task,
  bounded by `HostOptions.ShutdownTimeout` (the timeout also covers
  `StoppingAsync`/`StoppedAsync`):

```csharp
public override async Task StopAsync(CancellationToken cancellationToken)
{
    logger.LogInformation("CleanupWorker is stopping");
    await base.StopAsync(cancellationToken); // cancels ExecuteAsync and waits
}
```

- If you override `StartAsync` or `StopAsync`, call and `await` the base
  implementation, otherwise the service won't start or shut down properly.
- Use the `finally` block (or code after the loop) for cleanup that must run on
  shutdown, keeping it inside the timeout.
- For a run-once worker, call `IHostApplicationLifetime.StopApplication()`
  when done, otherwise the host keeps running.

## Exceptions

- Since .NET 6 an unhandled exception from `ExecuteAsync` is logged and the
  host is stopped: the default is `BackgroundServiceExceptionBehavior.StopHost`.
  Before .NET 6 the exception was lost and the process kept running
  ("zombie" service).
- `BackgroundServiceExceptionBehavior.Ignore` keeps the host alive but hides
  the failure. Only choose it if the worker handles its own errors.
- Catch **inside** the loop, per item: one poison item must not kill the
  worker.
- For Windows services that should restart through SCM recovery, terminate
  with a non-zero exit code on unrecoverable errors (the official sample calls
  `Environment.Exit(1)`), because `StopHost` shuts down cleanly.

```csharp
builder.Services.Configure<HostOptions>(options =>
{
    options.ShutdownTimeout = TimeSpan.FromSeconds(20);
});
```

## Scoped services

Hosted services are singletons, so a scoped service injected into the
constructor becomes a captive dependency (and scope validation fails in
Development). Inject `IServiceScopeFactory` and create one `AsyncServiceScope`
per unit of work, resolving scoped services inside it - never one scope for
the whole application lifetime.

## Alternative: custom IHostedService with a timer

For timer-driven work implement `IHostedService` and `IAsyncDisposable`:

- `StartAsync` creates/starts the `System.Threading.Timer`.
- `StopAsync` disables it (`Change(Timeout.Infinite, 0)`).
- `DisposeAsync` disposes it.

A `Timer` callback runs on the thread pool and does **not** wait for the
previous callback, so guard reentrancy (or prefer `PeriodicTimer`).

## Pitfalls

- Fire-and-forget tasks started from `StartAsync`: the host does not track
  them.
- Caching the stopping token in a singleton and using it after cancellation.
- Treating every `OperationCanceledException` as shutdown even when the token
  was not canceled (a real timeout).
- Long blocking calls in `ExecuteAsync` delay both startup and shutdown.

## Sources

- Microsoft Learn: [Worker Services in .NET](https://learn.microsoft.com/dotnet/core/extensions/workers)
- Microsoft Learn: [.NET Generic Host](https://learn.microsoft.com/dotnet/core/extensions/generic-host)
- Microsoft Learn: [Implement the IHostedService interface](https://learn.microsoft.com/dotnet/core/extensions/timer-service)
- Microsoft Learn: [Use scoped services within a BackgroundService](https://learn.microsoft.com/dotnet/core/extensions/scoped-service)
- Microsoft Learn: [.NET 6 breaking change: exception handling in hosting](https://learn.microsoft.com/dotnet/core/compatibility/core-libraries/6.0/hosting-exception-handling)
- Microsoft Learn: [BackgroundService class](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundservice)
- Microsoft Learn: [BackgroundService.StartAsync](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundservice.startasync)
- Microsoft Learn: [IHostedLifecycleService](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.ihostedlifecycleservice)
- Microsoft Learn: [HostOptions](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions)
- Microsoft Learn: [HostOptions.ShutdownTimeout](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions.shutdowntimeout)
- Microsoft Learn: [BackgroundServiceExceptionBehavior](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.backgroundserviceexceptionbehavior)
