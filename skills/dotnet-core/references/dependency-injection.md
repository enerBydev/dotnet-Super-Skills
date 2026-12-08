---
title: Dependency injection and options in .NET
skill: dotnet-core
tech:
  - dotnet-core
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/extensions/dependency-injection
  - https://learn.microsoft.com/dotnet/core/extensions/options
  - https://learn.microsoft.com/dotnet/core/extensions/httpclient-factory
license: CC-BY-4.0
---

# Dependency injection, options and HttpClient

## Lifetimes

| Lifetime | Created | Typical use |
| --- | --- | --- |
| `Singleton` | once per root provider | stateless services, caches, options monitors |
| `Scoped` | once per scope (per request in ASP.NET Core) | `DbContext`, request-bound state |
| `Transient` | every resolution | lightweight stateless helpers |

Rules:

- A singleton must never depend on a scoped service (**captive dependency**).
- A scoped service must never be resolved from the root provider.
- `IDisposable` services resolved from DI are disposed by the container;
  never register an instance you also dispose yourself.
- `ValidateScopes` and `ValidateOnBuild` (on by default in Development) catch
  most graph errors at startup - keep them on.

## Registration patterns

```csharp
builder.Services.AddSingleton<IClock, SystemClock>();
builder.Services.AddScoped<OrderService>();
builder.Services.AddKeyedSingleton<IPaymentProvider, StripeProvider>("stripe");
builder.Services.TryAddEnumerable(ServiceDescriptor.Singleton<IHostedService, Warmup>());
```

- Extension methods per feature (`AddOrders()`) keep `Program.cs` readable.
- `TryAdd*` makes registration idempotent when several packages register the
  same abstraction.

## Options pattern

| Interface | Lifetime | Notes |
| --- | --- | --- |
| `IOptions<T>` | singleton | value computed once |
| `IOptionsSnapshot<T>` | scoped | re-reads config per scope |
| `IOptionsMonitor<T>` | singleton | change notifications, current value |

```csharp
builder.Services.AddOptions<OrdersOptions>()
    .Bind(builder.Configuration.GetSection("Orders"))
    .ValidateDataAnnotations()
    .Validate(o => o.PageSize > 0, "PageSize must be positive")
    .ValidateOnStart();
```

Never read `IConfiguration` scattered across the codebase: bind once, inject
the options.

## IHttpClientFactory

```csharp
builder.Services.AddHttpClient<GitHubClient>(client =>
{
    client.BaseAddress = new Uri("https://api.github.com/");
    client.DefaultRequestHeaders.UserAgent.ParseAdd("dotnet-super-skills/0.1");
});
```

- Never `new HttpClient()` per call and never keep one forever without knowing
  the DNS/socket story: the factory handles handler rotation.
- Typed clients keep the API in one class; named clients are for dynamic URLs.
- `Microsoft.Extensions.Http.Resilience` adds retry/timeout/circuit breaker via
  `AddStandardResilienceHandler()`.

## Background services and scopes

```csharp
public sealed class Cleaner(IServiceScopeFactory scopes) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // ...
    }
}
```

A `BackgroundService` is a singleton: create a scope per unit of work.

## Sources

- Microsoft Learn: [Dependency injection in .NET](https://learn.microsoft.com/dotnet/core/extensions/dependency-injection)
- Microsoft Learn: [Options pattern in .NET](https://learn.microsoft.com/dotnet/core/extensions/options)
- Microsoft Learn: [IHttpClientFactory](https://learn.microsoft.com/dotnet/core/extensions/httpclient-factory)
