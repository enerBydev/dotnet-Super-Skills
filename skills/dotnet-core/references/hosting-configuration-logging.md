---
title: Hosting, configuration, logging and shutdown
skill: dotnet-core
tech:
  - dotnet-core
  - csharp
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/extensions/generic-host
  - https://learn.microsoft.com/dotnet/core/extensions/configuration
  - https://learn.microsoft.com/dotnet/core/extensions/configuration-providers
  - https://learn.microsoft.com/dotnet/core/extensions/logging
  - https://learn.microsoft.com/dotnet/core/extensions/logging-providers
  - https://learn.microsoft.com/dotnet/core/extensions/options
  - https://learn.microsoft.com/dotnet/core/extensions/scoped-service
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions
  - https://learn.microsoft.com/dotnet/api/microsoft.extensions.dependencyinjection.servicecollectionhostedserviceextensions.addhostedservice
license: CC-BY-4.0
---

# Hosting, configuration and logging

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## Generic host and lifetime

`Host.CreateApplicationBuilder(args)` returns a `HostApplicationBuilder`
(`IHostApplicationBuilder`): the recommended style for new apps since .NET 6
and what current templates use. The legacy `Host.CreateDefaultBuilder` returns
an `IHostBuilder` with the same defaults and a callback-based API.

```csharp
HostApplicationBuilder builder = Host.CreateApplicationBuilder(args);
builder.Services.AddHostedService<WarmupService>();

using IHost host = builder.Build();
await host.RunAsync();
```

- The host owns DI, logging, configuration, shutdown and the hosted services.
- `Build()` produces an `IHost`; `Run()`/`RunAsync()` start the hosted services
  and block until the host stops.
- The framework registers `IHostApplicationLifetime`, `IHostLifetime` and
  `IHostEnvironment` for you.
- `IHostApplicationLifetime` exposes `ApplicationStarted`,
  `ApplicationStopping` and `ApplicationStopped` (cancellation tokens) plus
  `StopApplication()`.
- `IHostLifetime` decides when the host starts and stops;
  `Microsoft.Extensions.Hosting.Internal.ConsoleLifetime` is the default and
  the last registered implementation wins.
- `AddHostedService<T>()` registers `T` as an `IHostedService` - and hosted
  services are **singletons**. Never inject a scoped service into the
  constructor: inject `IServiceScopeFactory` and create one scope per unit of
  work.

Background worker internals (`ExecuteAsync`, `StopAsync` order, exception
behavior, queues, deployment) are owned by `dotnet-workers`.

## Configuration precedence

Configuration is a read-only view over key/value pairs merged from
providers. Last one wins: when two providers define the same key, the one
added later overrides the earlier one.

The default chain from `Host.CreateApplicationBuilder`, highest priority
first:

1. command line
2. environment variables
3. app secrets (Secret Manager, `Development` only)
4. `appsettings.{Environment}.json`
5. `appsettings.json`
6. chained configuration

So command line > environment variables > appsettings.{Environment}.json >
appsettings.json. `{Environment}` is `IHostEnvironment.EnvironmentName`
(`Development`, `Staging`, `Production`, ...).

- Keys are case-insensitive; `:` is the hierarchy delimiter
  (`Orders:PageSize`). Environment variables cannot use `:` on every platform,
  so use `__` (`Orders__PageSize`).
- File providers accept `optional` and `reloadOnChange`; `appsettings.json` is
  reloadable by default in the host.
- `builder.Configuration.Sources.Clear()` removes the defaults - do that only
  when you re-add everything you need.
- Don't read `IConfiguration` scattered across the codebase: bind a section to
  an options class. The `IOptions<T>`/`IOptionsSnapshot<T>`/`IOptionsMonitor<T>`
  lifetimes are covered in `dependency-injection.md`.

## Options validation

An options class must be non-abstract, have a public parameterless constructor
and public read-write properties (fields are not bound).

```csharp
builder.Services.AddOptions<OrdersOptions>()
    .Bind(builder.Configuration.GetSection(OrdersOptions.SectionName))
    .ValidateDataAnnotations()
    .Validate(o => o.PageSize > 0, "PageSize must be positive")
    .ValidateOnStart();
```

- Without `ValidateOnStart()` validation runs lazily on first access:
  `OptionsValidationException` surfaces wherever `IOptions<T>.Value` is first
  read - often inside a request, far from startup.
- `ValidateOnStart()` forces validation during host startup, so a bad
  configuration fails fast instead of at the first request.
- `IValidateOptions<T>` moves complex rules (cross-field checks, regex) into a
  testable class.
- `ValidateDataAnnotations()` needs the `Microsoft.Extensions.Options.DataAnnotations`
  package.

## Logging providers, categories and scopes

`CreateApplicationBuilder` adds the Console, Debug, EventSource and (Windows
only) EventLog providers. Override them with `ClearProviders()` and the
providers you want (`AddConsole()`, `AddOpenTelemetry()`, ...).

Configuration lives in the `Logging` section:

```json
{
  "Logging": {
    "LogLevel": { "Default": "Information", "Microsoft": "Warning" },
    "Console": { "IncludeScopes": true, "LogLevel": { "Default": "Information" } }
  }
}
```

- A category is usually the fully qualified class name: inject
  `ILogger<T>` and the category is `T`'s name. The longest matching category
  prefix wins.
- `Logging.{ProviderName}.LogLevel` overrides `Logging.LogLevel`. Provider
  aliases are `Console`, `Debug`, `EventSource`, `EventLog`, ...
- Levels: `Trace` 0, `Debug` 1, `Information` 2, `Warning` 3, `Error` 4,
  `Critical` 5, `None` 6. Setting a level enables that level and above; the
  default when nothing is configured is `Information`.
- `BeginScope` groups a logical operation and attaches the same data to every
  message logged inside the scope until it is disposed. The Console provider
  only shows scopes with `IncludeScopes = true`.

## Structured logging

Use message templates with named placeholders and pass the values as
arguments:

```csharp
logger.LogInformation("Order {OrderId} shipped in {ElapsedMs} ms", order.Id, elapsedMs);

// not: string interpolation loses the structure
logger.LogInformation($"Order {order.Id} shipped in {elapsedMs} ms");
```

- The arguments reach the logging system as key/value pairs, so providers can
  store them as fields and you can query `OrderId` instead of parsing text.
- Interpolation formats eagerly into a single string: it allocates even when
  the level is disabled and destroys the structured properties. Analyzer
  CA2254 flags non-static templates.
- Placeholder names are documentation; the values are bound positionally.
- For hot paths prefer `[LoggerMessage]` source-generated methods: they avoid
  boxing and parsing of the template.
- Pass exceptions as the exception argument, and pick the level deliberately:
  `Information` for normal flow, `Warning` for unexpected but non-failing,
  `Error` for a failed operation, `Critical` for immediate attention.

## Graceful shutdown

`ConsoleLifetime` listens for SIGINT (Ctrl+C), SIGQUIT and SIGTERM (what
`docker stop` sends) and calls `StopApplication()`. The sequence:

1. `ApplicationStopping` is raised and `RunAsync`'s wait is unblocked.
2. `IHost.StopAsync()` stops the hosted services; their cancellation token is
   canceled and `StopAsync` waits for the work to finish.
3. `ApplicationStopped` is raised and `RunAsync` returns.

```csharp
builder.Services.Configure<HostOptions>(options =>
{
    options.ShutdownTimeout = TimeSpan.FromSeconds(15);
});
```

- `HostOptions.ShutdownTimeout` (default 30 seconds) bounds step 2. Work that
  ignores the token is abandoned at the timeout.
- Honor the stopping token in every await, and drain in-flight items inside
  the timeout.
- Call `IHostApplicationLifetime.StopApplication()` to stop yourself instead
  of `Environment.Exit`, which skips `finally` blocks and the graceful path.
- Don't start new long-running work in `StopAsync`; stop dispatchers first,
  then drain.
- Worker shutdown patterns and the ASP.NET Core request-drain details are
  covered by `dotnet-workers` and `dotnet-aspnetcore` respectively.

## Sources

- Microsoft Learn: [.NET Generic Host](https://learn.microsoft.com/dotnet/core/extensions/generic-host)
- Microsoft Learn: [Configuration in .NET](https://learn.microsoft.com/dotnet/core/extensions/configuration)
- Microsoft Learn: [Configuration providers in .NET](https://learn.microsoft.com/dotnet/core/extensions/configuration-providers)
- Microsoft Learn: [Logging in C# - .NET](https://learn.microsoft.com/dotnet/core/extensions/logging)
- Microsoft Learn: [Logging providers in .NET](https://learn.microsoft.com/dotnet/core/extensions/logging-providers)
- Microsoft Learn: [Options pattern in .NET](https://learn.microsoft.com/dotnet/core/extensions/options)
- Microsoft Learn: [Use scoped services within a BackgroundService](https://learn.microsoft.com/dotnet/core/extensions/scoped-service)
- Microsoft Learn: [HostOptions](https://learn.microsoft.com/dotnet/api/microsoft.extensions.hosting.hostoptions)
- Microsoft Learn: [AddHostedService](https://learn.microsoft.com/dotnet/api/microsoft.extensions.dependencyinjection.servicecollectionhostedserviceextensions.addhostedservice)
