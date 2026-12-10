---
title: ServiceDefaults
skill: dotnet-aspire
tech:
  - aspire
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/aspire-sdk-templates
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/telemetry/
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/health-checks/
license: CC-BY-4.0
---

# ServiceDefaults

> Distilled from official documentation with attribution (CC BY 4.0).

## What the ServiceDefaults project is

The Aspire templates generate a shared project (for example
`AspireApp.ServiceDefaults`) that centralizes the configuration reused by every
service in the solution: **resilience, service discovery and telemetry**.
Each service references it and calls:

```csharp title="Program.cs"
var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();   // OpenTelemetry, health checks, service discovery, resilience

var app = builder.Build();
app.MapDefaultEndpoints();      // maps /health and /alive in Development
app.Run();
```

Caveat from the docs: the ServiceDefaults template takes a `FrameworkReference`
on `Microsoft.AspNetCore.App`, which may not be ideal for every project type
(for example non-web workers or mobile targets).

## OpenTelemetry: logs, metrics and traces

Aspire uses the .NET OpenTelemetry SDK to collect the three pillars:

| Signal | .NET API |
| --- | --- |
| Logs | `ILogger` |
| Traces | `Activity` |
| Metrics | `Meter`, `Instrument<T>` |

`ConfigureOpenTelemetry` enables logging, tracing and metrics for the app and
registers exporters. The export mechanism is **OTLP** (OpenTelemetry Protocol),
over REST or gRPC, so any OTLP-capable backend can receive the data.

In local development Aspire sets these environment variables automatically:

- `OTEL_SERVICE_NAME=myfrontend`
- `OTEL_RESOURCE_ATTRIBUTES=service.instance.id=...`
- `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318`

Small export intervals (`OTEL_BSP_SCHEDULE_DELAY`,
`OTEL_BLRP_SCHEDULE_DELAY`, `OTEL_METRIC_EXPORT_INTERVAL`) make data appear
quickly in the dashboard.

For deployment, configure the same variables for the target environment; for
example point `OTEL_EXPORTER_OTLP_ENDPOINT` at the environment's collector or
monitoring service. OTLP exporting is disabled when
`OTEL_EXPORTER_OTLP_ENDPOINT` isn't configured. The Aspire dashboard is the
default local OTLP viewer.

Instrumentation is per application: running a service through Aspire does not
instrument every language or library automatically. Add the packages you need
(ASP.NET Core, HttpClient, database clients, runtime) and an exporter for
production (Prometheus, Azure Monitor, or any OTLP backend).

## Health checks

`AddServiceDefaults` + `MapDefaultEndpoints` expose two endpoints **in the
Development environment**:

- `GET /health` - readiness: are dependencies connected and is the app ready
  for traffic?
- `GET /alive` - liveness: has the process crashed or deadlocked? Only checks
  tagged `live` must pass.

In non-development environments the endpoints are disabled by default. If you
enable them, protect them with host filtering and/or authorization, and
consider request timeouts and output caching.

Integration health checks contribute to the result. For example the PostgreSQL
integration verifies that a connection can be established and a query executed.
They can be disabled through configuration:

```json title="appsettings.json"
{
  "Aspire": {
    "Npgsql": {
      "DisableHealthChecks": true
    }
  }
}
```

Distinguish the two contexts:

| Health check type | Where it runs | Question it answers |
| --- | --- | --- |
| AppHost resource checks | AppHost project | Is my dependency ready? Used by `WaitFor` and the dashboard |
| Service endpoint checks | Your application | Am I healthy? Used by load balancers and probes |

For deployment, `WithHttpProbe(ProbeType.Readiness, "/health")` and
`WithHttpProbe(ProbeType.Liveness, "/alive")` declare the probes each target
(Azure Container Apps, Kubernetes, App Service) configures.

## Resilience

ServiceDefaults also centralizes the **resilience** configuration shared by
every service. The templates point at the .NET HTTP resilience guidance, so
outgoing HTTP calls use one consistent policy instead of each service rolling
its own. Policy details and customization belong to the `dotnet-core` skill;
the rule here is: keep the policy in ServiceDefaults, not duplicated per
client.

## When to modify ServiceDefaults

Do:

- Add exporters for the target environment (OTLP collector, Azure Monitor,
  Prometheus).
- Add instrumentation sources/meters for your own `ActivitySource` and `Meter`.
- Add health checks for dependencies the service really needs.
- Adjust resilience when a specific service has different requirements, but
  document why.

Don't:

- Put domain models, business services or shared application code there: it is
  cross-cutting infrastructure configuration only.
- Fork it per service: one shared project, referenced by all.
- Turn the health endpoints on in production without protecting them.

## Checklist

1. Does every service call `AddServiceDefaults()` and `MapDefaultEndpoints()`?
2. Is telemetry actually reaching the dashboard (or the configured exporter)?
3. Are `/health` and `/alive` probed in the deployment, with the right tags?
4. Is the OTLP endpoint configured in every environment, or intentionally
   absent?
5. Is the ServiceDefaults project free of business logic?

## Sources

- Microsoft Learn: [Aspire SDK templates for new apps](https://learn.microsoft.com/dotnet/aspire/fundamentals/aspire-sdk-templates)
- Microsoft Learn: [OpenTelemetry and distributed tracing in Aspire](https://learn.microsoft.com/dotnet/aspire/fundamentals/telemetry/)
- Microsoft Learn: [Health checks](https://learn.microsoft.com/dotnet/aspire/fundamentals/health-checks/)
