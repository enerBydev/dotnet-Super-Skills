---
title: Middleware pipeline and hosting in ASP.NET Core
skill: dotnet-aspnetcore
tech:
  - aspnetcore
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/fundamentals/middleware
  - https://learn.microsoft.com/aspnet/core/fundamentals/host/generic-host
  - https://learn.microsoft.com/aspnet/core/fundamentals/configuration
license: CC-BY-4.0
---

# Middleware and hosting

## Pipeline order

The pipeline is a chain: each middleware decides to call the next or
short-circuit. A commonly correct order for a web app:

1. `UseExceptionHandler` (first: catches everything downstream)
2. `UseHsts` (production)
3. `UseHttpsRedirection`
4. `UseStaticFiles` / `MapStaticAssets` (.NET 9+)
5. `UseRouting` (implicit in minimal hosting)
6. `UseCors`
7. `UseRateLimiter` (after routing for endpoint policies)
8. `UseAuthentication`
9. `UseAuthorization`
10. custom middleware
11. `UseOutputCache` and endpoint mappings (`MapControllers`, `MapGet`, hubs, ...)

Rules of thumb:

- Anything that writes headers/status must run before the response starts.
- Authorization needs authentication before it.
- Endpoint mappings are terminal.
- `app.Use` = call next; `app.Run` = terminal; `app.Map` = branch on path.

## Writing middleware

```csharp
// Convention-based: singleton, scoped services via InvokeAsync parameters.
public sealed class RequestIdMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, ILogger<RequestIdMiddleware> logger)
    {
        context.TraceIdentifier = context.Request.Headers["X-Request-Id"].FirstOrDefault()
            ?? Guid.NewGuid().ToString("N");
        logger.LogInformation("request {Id}", context.TraceIdentifier);
        await next(context);
    }
}
```

- Middleware is singleton: never inject scoped services in the constructor.
- Implement `IMiddleware` if you need scoped constructor injection (it is
  resolved per request, but adds overhead).
- Use `context.Response.OnStarting` for headers that depend on the result.

## Hosting and configuration

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true);
builder.Services.AddProblemDetails();
var app = builder.Build();
```

- Configuration sources, last wins: `appsettings.json`,
  `appsettings.{Environment}.json`, user secrets (Development), environment
  variables, command line.
- `ASPNETCORE_ENVIRONMENT` selects the environment; never rely on
  `Development` in production.
- Kestrel settings live in `appsettings.json` or code; behind a proxy use
  forwarded headers explicitly.
- Health checks: `AddHealthChecks()` + `MapHealthChecks("/health")`.
- Background work: `IHostedService`/`BackgroundService`; register as hosted
  service, create a scope per unit of work.
- Graceful shutdown: `IHostApplicationLifetime.ApplicationStopping` and pass
  `CancellationToken` down.

## Common failures

| Symptom | Likely cause |
| --- | --- |
| 404 on an existing route | `UseRouting`/mapping order, missing endpoint mapping |
| 401 but token is valid | authentication scheme not registered or order |
| CORS error only in browser | `UseCors` after endpoints or wrong policy order |
| response headers ignored | written after the response started |
| scoped service error at startup | scoped service injected into middleware singleton |

## Sources

- Microsoft Learn: [ASP.NET Core middleware](https://learn.microsoft.com/aspnet/core/fundamentals/middleware)
- Microsoft Learn: [.NET Generic Host](https://learn.microsoft.com/aspnet/core/fundamentals/host/generic-host)
- Microsoft Learn: [Configuration in ASP.NET Core](https://learn.microsoft.com/aspnet/core/fundamentals/configuration)
