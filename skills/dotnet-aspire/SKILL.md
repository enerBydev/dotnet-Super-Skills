---
name: dotnet-aspire
description: >
  Aspire (.NET Aspire) distributed-app orchestration: AppHost resource model,
  WithReference service discovery, hosting and client integrations,
  ServiceDefaults (OpenTelemetry, health checks, resilience), the Aspire
  dashboard and deployment. Úsala para AppHost, orquestar servicios y
  contenedores, service discovery, ServiceDefaults, dashboard de Aspire,
  integraciones y despliegue de aplicaciones distribuidas.
metadata:
  tech:
    - aspire
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Aspire

## When to use

- Composing a distributed app in an AppHost: projects, containers, databases,
  caches, messaging and cloud resources.
- Wiring dependencies with `WithReference`/`WaitFor`, or debugging service
  discovery ("No endpoints resolved", wrong URL).
- Parameters, secrets and connection strings in the AppHost.
- ServiceDefaults: shared OpenTelemetry, health checks and HTTP resilience.
- Reading logs, traces and metrics in the Aspire dashboard.
- Publishing/deploying: `aspire publish`, Docker Compose, Kubernetes, Azure.

For the web host itself (middleware, routing, auth) load `dotnet-aspnetcore`;
for the resilience policies behind ServiceDefaults load `dotnet-core`; for
tests of the distributed app load `dotnet-testing`.

## Checklist

1. **AppHost**: which resources exist and who depends on whom? References are
   explicit: nothing is discovered implicitly.
2. **Names are contracts**: resource names become environment variables and
   DNS names (`ConnectionStrings__{name}`, `services__{name}__{scheme}__0`).
   Rename with care.
3. **Parameters and secrets**: `AddParameter("...", secret: true)` or
   `AddConnectionString`; never hardcode credentials in AppHost code.
4. **ServiceDefaults**: every service calls `AddServiceDefaults()` and maps
   health endpoints with `MapDefaultEndpoints()`.
5. **Dashboard**: are logs, traces and metrics arriving? Is the resource
   healthy, or only running?
6. **Run or deploy**: `aspire run` for the inner loop; `aspire publish` to
   generate artifacts for the target (Compose, Kubernetes, Azure).

## References

| File | Load when |
| --- | --- |
| [references/app-host.md](references/app-host.md) | AppHost projects, resource model, `WithReference`, service discovery, parameters/secrets, run vs publish, networking |
| [references/service-defaults.md](references/service-defaults.md) | ServiceDefaults project, OpenTelemetry, health checks, HTTP resilience, what to modify |
| [references/integrations-deploy.md](references/integrations-deploy.md) | Hosting/client integrations, manifest and `aspire publish`, deployment targets, dashboard and telemetry in development |

## Golden rules

- The AppHost is dev-time orchestration, not a production runtime.
- Prefer `WithReference` + `WaitFor` over hardcoded URLs and manual startup
  ordering.
- Keep business logic out of the AppHost and ServiceDefaults.
- Don't invent package names or versions: add integrations with `aspire add`
  and keep them current with `aspire update`.
- Aspire 13.1 requires the .NET 10 SDK or later: check `dotnet --info` before
  blaming the app.
- Secrets live in parameters or user secrets, never in AppHost literals or
  committed `appsettings.json`.
