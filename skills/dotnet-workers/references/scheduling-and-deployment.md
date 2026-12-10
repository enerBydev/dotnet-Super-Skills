---
title: Scheduling and deployment for workers
skill: dotnet-workers
tech:
  - dotnet-core
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/extensions/workers
  - https://learn.microsoft.com/dotnet/standard/threading/timers
  - https://learn.microsoft.com/dotnet/api/system.threading.periodictimer
  - https://learn.microsoft.com/dotnet/api/system.threading.periodictimer.waitfornexttickasync
  - https://learn.microsoft.com/dotnet/standard/datetime/timeprovider-overview
  - https://learn.microsoft.com/dotnet/core/extensions/windows-service
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.systemdhostbuilderextensions
  - https://learn.microsoft.com/dotnet/core/extensions/cloud-service
  - https://learn.microsoft.com/dotnet/core/deploying/
  - https://learn.microsoft.com/dotnet/core/extensions/logging
  - https://learn.microsoft.com/dotnet/core/diagnostics/metrics
  - https://learn.microsoft.com/dotnet/core/diagnostics/distributed-tracing
  - https://learn.microsoft.com/dotnet/core/diagnostics/observability-with-otel
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.diagnostics.healthchecks.healthcheckservice
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.dependencyinjection.healthcheckservicecollectionextensions.addhealthchecks
license: CC-BY-4.0
---

# Scheduling and deployment for workers

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## PeriodicTimer (since .NET 6)

.NET ships three thread-pool timers: `System.Threading.Timer` (callback),
`System.Timers.Timer` (event) and `System.Threading.PeriodicTimer`, which lets
the caller await individual ticks before doing work.

```csharp
public sealed class PollingWorker(TimeProvider time, ILogger<PollingWorker> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), time);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await PollAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Poll failed"); // keep the loop alive
            }
        }
    }
}
```

- `WaitForNextTickAsync` returns `true` on a tick and `false` when the timer is
  disposed; it accepts a `CancellationToken` for the single wait.
- The timer behaves like an auto-reset event: ticks that occur between waits
  are coalesced into one, so a slow iteration does not queue up work.
- It is intended for a single consumer: never call `WaitForNextTickAsync`
  concurrently.
- `PeriodicTimer(TimeSpan, TimeProvider)` exists for testable scheduling.
- Do work **after** awaiting the tick; do not fire-and-forget inside the loop.

## TimeProvider for testability

- `System.TimeProvider` abstracts the current time, local time zone,
  high-frequency timestamps and timers. It is part of the framework since
  .NET 8 (`Microsoft.Bcl.TimeProvider` for older targets).
- `TimeProvider.System` is the real implementation; the
  `Microsoft.Extensions.TimeProvider.Testing` package provides
  `FakeTimeProvider` to advance time in unit tests.
- Async APIs accept it directly: `Task.Delay(TimeSpan, TimeProvider,
  CancellationToken)` and `PeriodicTimer(TimeSpan, TimeProvider)`.
- Register it in DI (`AddSingleton(TimeProvider.System)`) and inject it
  instead of calling `DateTimeOffset.UtcNow` inside the worker.

## Worker Service template

- `dotnet new worker` creates a project using `Microsoft.NET.Sdk.Worker`,
  with `Program.cs` (`Host.CreateApplicationBuilder`, `AddHostedService`,
  `host.Run()`) and a `Worker : BackgroundService`.
- The Worker template does **not** enable server GC by default. Long-running
  services should evaluate it: `<ServerGarbageCollection>true</ServerGarbageCollection>`.
- For a short-lived job with DI/logging/configuration, the Generic Host is
  enough: build the host, resolve the job, run it, return an exit code from
  `Main` (0 success, non-zero failure).

## Deployment

### Windows service

- Add the `Microsoft.Extensions.Hosting.WindowsServices` package and call
  `builder.Services.AddWindowsService(options => options.ServiceName = "...")`.
- Publish a single-file executable:
  `dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true`.
- Register with `sc.exe create "<Name>" binpath= "C:\Path\App.WindowsService.exe"`.
- Configure SCM recovery (`sc.exe failure ... actions= restart/60000`) and use
  the Windows Event Log for logging.

### systemd (Linux)

- Add the `Microsoft.Extensions.Hosting.Systemd` package and call
  `builder.Services.AddSystemd()` (or `UseSystemd()` on an `IHostBuilder`).
  It sets the host lifetime to `SystemdLifetime`, sends the application
  started/stopping notifications and formats console logging for systemd.
- The unit file relies on those notifications (`Type=notify`), with
  `ExecStart` pointing at the published app; `SIGTERM` from systemd triggers the
  normal graceful shutdown.

### Container

- The Worker template can generate a Dockerfile; or publish the image with the
  SDK: `dotnet publish -c Release -t:PublishContainer`.
- `ConsoleLifetime` handles `SIGTERM` (sent by `docker stop`), so shutdown is
  graceful: do not wrap the app in a shell script that fails to forward the
  signal, and keep the app as the container entry point.
- The official tutorial deploys the containerized worker to Azure Container
  Instances via Azure Container Registry.

### Publishing

- Framework-dependent (default, small, needs the runtime) vs self-contained
  (bundles the runtime, no roll-forward) vs single-file (one binary, larger,
  slower start). Publish for a RID when the app has native dependencies:
  `dotnet publish -c Release -r linux-x64 --self-contained true`.

## Health checks and observability

- `builder.Services.AddHealthChecks()` registers `HealthCheckService` as a
  singleton; register checks with `AddCheck<T>()` and call
  `CheckHealthAsync(token)` to get the aggregated status.
- A plain worker exposes nothing by itself: report the result through logs,
  metrics or a heartbeat file, or host an HTTP endpoint (see
  `dotnet-aspnetcore`).
- Logs: use `ILogger` with structured properties. The host adds Console, Debug,
  EventSource and (on Windows only) EventLog providers by default.
- Metrics: `System.Diagnostics.Metrics.Meter`; tracing: `ActivitySource` and
  `Activity`. OpenTelemetry collects them and exports with OTLP.
- Emit at least: items processed, items failed, queue depth, iteration
  duration; include worker id, job id and attempt in scopes.
- Distinguish liveness (process up) from readiness (worker actually
  processing): a worker waiting forever on a blocked dependency is alive but
  not ready.

## Sources

- Microsoft Learn: [Worker Services in .NET](https://learn.microsoft.com/dotnet/core/extensions/workers)
- Microsoft Learn: [Timers](https://learn.microsoft.com/dotnet/standard/threading/timers)
- Microsoft Learn: [PeriodicTimer class](https://learn.microsoft.com/dotnet/api/system.threading.periodictimer)
- Microsoft Learn: [PeriodicTimer.WaitForNextTickAsync](https://learn.microsoft.com/dotnet/api/system.threading.periodictimer.waitfornexttickasync)
- Microsoft Learn: [What is the TimeProvider class](https://learn.microsoft.com/dotnet/standard/datetime/timeprovider-overview)
- Microsoft Learn: [Create Windows Service using BackgroundService](https://learn.microsoft.com/dotnet/core/extensions/windows-service)
- Microsoft Learn: [SystemdHostBuilderExtensions](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.systemdhostbuilderextensions)
- Microsoft Learn: [Deploy a Worker Service to Azure](https://learn.microsoft.com/dotnet/core/extensions/cloud-service)
- Microsoft Learn: [.NET application publishing overview](https://learn.microsoft.com/dotnet/core/deploying/)
- Microsoft Learn: [Logging in C#](https://learn.microsoft.com/dotnet/core/extensions/logging)
- Microsoft Learn: [Metrics overview](https://learn.microsoft.com/dotnet/core/diagnostics/metrics)
- Microsoft Learn: [Distributed tracing](https://learn.microsoft.com/dotnet/core/diagnostics/distributed-tracing)
- Microsoft Learn: [.NET Observability with OpenTelemetry](https://learn.microsoft.com/dotnet/core/diagnostics/observability-with-otel)
- Microsoft Learn: [HealthCheckService](https://learn.microsoft.com/dotnet/api/microsoft.extensions.diagnostics.healthchecks.healthcheckservice)
- Microsoft Learn: [AddHealthChecks](https://learn.microsoft.com/dotnet/api/microsoft.extensions.dependencyinjection.healthcheckservicecollectionextensions.addhealthchecks)
