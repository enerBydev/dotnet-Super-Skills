---
name: dotnet-aspnetcore
description: >
  ASP.NET Core web development: minimal APIs, middleware pipeline order, hosting,
  routing, model binding, validation, authentication/authorization, OpenAPI, and
  Blazor/SignalR entry points. Úsala para Program.cs, WebApplication, endpoints,
  middleware, controllers, configuración web y errores de pipeline HTTP.
metadata:
  tech:
    - aspnetcore
  versions:
    - "8.0"
    - "9.0"
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# ASP.NET Core

## When to use

- Minimal APIs, controllers, routing, binding and validation.
- Middleware order, hosting, configuration, environments.
- Authentication/authorization wiring, OpenAPI, static assets.
- Entry points for Blazor and SignalR (dedicated skills planned).

## Checklist

1. `Program.cs` is the source of truth: check builder services, middleware
   order and endpoint mappings before answering.
2. Reproduce the pipeline order mentally: the first middleware that writes a
   response wins.
3. For "works locally, fails deployed": check configuration sources,
   environment names, forwarded headers and HTTPS redirection.
4. For "DI error in a middleware": middleware is singleton; scoped services
   go in `InvokeAsync` parameters, not the constructor (unless `IMiddleware`).

## References

| File | Load when |
| --- | --- |
| [references/minimal-apis.md](references/minimal-apis.md) | Endpoints, binding, validation, results, OpenAPI |
| [references/middleware-hosting.md](references/middleware-hosting.md) | Pipeline order, hosting, configuration, background services |

## Golden rules

- Don't add middleware "just in case": order is behavior.
- Bind configuration with the options pattern and validate at startup.
- Prefer built-in features of the target framework over extra packages; check
  the TFM first.
- Every endpoint that can fail returns a typed result or ProblemDetails.
