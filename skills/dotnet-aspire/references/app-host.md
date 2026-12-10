---
title: AppHost and the resource model
skill: dotnet-aspire
tech:
  - aspire
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/app-host-overview
  - https://learn.microsoft.com/dotnet/aspire/service-discovery/overview
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/external-parameters/
  - https://learn.microsoft.com/dotnet/aspire/architecture/overview
  - https://learn.microsoft.com/dotnet/aspire/fundamentals/networking-overview
license: CC-BY-4.0
---

# AppHost and the resource model

> Distilled from official documentation with attribution (CC BY 4.0).

## What the AppHost is

The AppHost is the code-first project where you declare your distributed
application's services and their relationships. It is a .NET console app
powered by `Aspire.Hosting.AppHost` that creates the builder, adds resources
and then runs:

```csharp title="AppHost.cs"
var builder = DistributedApplication.CreateBuilder(args);

// declare resources and references here

builder.Build().Run();
```

The AppHost is **not** a production runtime: in run mode it orchestrates local
resources for development, and in publish mode it emits deployment artifacts.

The app model is made of **resources**: projects, executables, containers,
databases, caches, messaging systems and cloud services. Integrations add
builder methods for each resource type (see
[integrations-deploy.md](integrations-deploy.md)).

## A minimal AppHost

```csharp title="AppHost.cs"
var builder = DistributedApplication.CreateBuilder(args);

var cache = builder.AddRedis("cache");
var db = builder.AddPostgres("postgres")
    .AddDatabase("appdb");

var api = builder.AddDotnetProject("api", "../Api/Api.csproj")
    .WithReference(cache)
    .WithReference(db)
    .WaitFor(db);

builder.AddViteApp("frontend", "../frontend")
    .WithHttpEndpoint(env: "PORT")
    .WithReference(api);

builder.Build().Run();
```

- `AddDotnetProject("api", "../Api/Api.csproj")` registers a .NET project
  resource by path; it is the form used throughout the current AppHost docs.
  The typed overload `AddProject<Projects.Api>("api")` also appears in the
  official release notes.
- `AddContainer("web", "nginx")` adds a container resource when no integration
  exists.
- `AddDatabase("appdb")` creates a child resource on the server; add
  `.WithDataVolume()` to persist data across container restarts.
- Resource names (`cache`, `postgres`, `api`) are the identity used by
  references, the dashboard, environment variables and DNS. Choose clear,
  stable names.

## References: what `WithReference` injects

Calling `WithReference(resource)` does two things: it injects configuration
into the consuming resource and it enables service discovery for that
dependency only. Resources that are not referenced are intentionally not
discoverable.

| Referenced resource | Injected configuration |
| --- | --- |
| Connection-string resource (database, cache) | `ConnectionStrings__{name}` with the connection string |
| Endpoint resource (project, container) | `{NAME}_{SCHEME}` environment variables (for example `APISERVICE_HTTPS=https://localhost:7001`) plus service discovery entries |

```csharp title="Program.cs"
// Any language or framework can read these variables directly.
var redis = Environment.GetEnvironmentVariable("ConnectionStrings__cache");
```

Related builder methods:

- `WaitFor(resource)`: delays startup until the dependency is healthy or
  running. Without it a frontend can start before its API is ready.
- `WithHttpHealthCheck("/health")`: adds an HTTP health check used by
  `WaitFor` and shown in the dashboard.
- `WithExternalHttpEndpoints()`: marks endpoints as reachable from outside the
  AppHost.

## Service discovery

When services are connected with `WithReference`, configuration is injected as
environment variables and the endpoint resolver translates logical names to
real addresses at runtime. The same code works locally (`localhost:5001`) and in
production (`catalog.internal.cloudapp.net:443`).

| URI format | Meaning |
| --- | --- |
| `https://catalog` | HTTPS only, default endpoint |
| `http://catalog` | HTTP only, default endpoint |
| `https+http://catalog` | Prefer HTTPS, fall back to HTTP |
| `https://_admin.catalog` | HTTPS to the endpoint named `admin` |

```csharp title="Program.cs"
builder.Services.AddHttpClient<CatalogClient>(
    static client => client.BaseAddress = new("https+http://catalog"));
```

- Named endpoints use the underscore prefix: `_endpointName.serviceName`.
- The same information is available as configuration
  (`Services:basket:https`) and as environment variables
  (`services__basket__https__0`), which is what non-.NET services read.
- Troubleshooting: a missing `WithReference`, a mismatched service name, or a
  service that failed to start. Verify the AppHost connects producer and
  consumer before debugging the client.

## Parameters and secrets

Parameters model values that come from outside the AppHost: secrets,
connection strings and per-environment configuration.

```csharp title="AppHost.cs"
var secret = builder.AddParameter("secret", secret: true);

builder.AddDotnetProject("api", "../Api/Api.csproj")
    .WithEnvironment("SECRET", secret);
```

- Values are read from the `Parameters` section of the AppHost
  configuration (`appsettings.json`, user secrets or any standard
  configuration source). If no value is found, you are prompted when running
  or publishing.
- Environment variables use the `Parameters__{parameter_name}` pattern, for
  example `Parameters__registry_endpoint`. Resolution order: environment
  variables, configuration files, then a prompt.
- `secret: true` tells the deployment system that the value must be treated as
  a secret. The dashboard parameter dialog offers **Save to user secret**.
- `AsOptional()`: the parameter isn't required; when absent it resolves to
  `null` and dependent resources don't wait. Don't make required credentials
  optional just to silence the prompt.
- `AddParameterFromConfiguration(name, "CustomConfig:Database:Password", secret: true)`
  reads a specific configuration key.
- `AddConnectionString("redis")` models an existing service from the
  `ConnectionStrings` section instead of creating a container.
- Missing parameters appear in the dashboard as **Unresolved parameters**; you
  can enter values there.

## Run mode vs publish mode

| | Run mode | Publish mode |
| --- | --- | --- |
| Purpose | Local development and debugging | Generate deployment artifacts |
| Behavior | Orchestrates processes, containers and emulators; wires endpoints and configuration | Doesn't orchestrate: lowers the app model and serializes it |
| Output | Running resources + dashboard | Docker Compose, Kubernetes manifests, Bicep/ARM, Terraform, CDK constructs (depends on the publisher) |
| Entry point | `aspire run` (or F5) | `aspire publish` |

The same AppHost definition serves both modes. Avoid run-only assumptions
(hardcoded localhost, local file paths, secrets in code) that break publish.

## Networking essentials

- **Proxy model**: for a proxied endpoint Aspire allocates a stable host port
  in front of the service; the service itself listens on a different port. The
  client only needs the proxy address.
- **Port allocation**: ports are assigned automatically unless you set them.
  `WithHttpEndpoint(port: 5066, env: "PORT")` gives the app a stable port and
  passes it through the `PORT` environment variable.
- **Proxyless endpoints**: `isProxied: false` connects directly to the
  resource and requires a `targetPort`. Starting with Aspire 13.4, endpoints on
  persistent executables and projects are proxyless by default.
- **Container networks**: containers reach each other by resource name
  (`postgres:5432`) on a dedicated bridge network; host services use exposed
  container ports.
- **Browser-facing origins**: for CORS or auth redirect URIs use
  `PrimaryBrowserOrigin` / `BrowserOrigins` on the endpoint reference instead
  of the service-discovery address.

## Pitfalls

- Hardcoding `http://localhost:5001` instead of referencing the resource.
- Forgetting `WaitFor`, so the consumer starts before the dependency is ready.
- Renaming a resource after consumers rely on its environment variable names.
- Expecting `/health` and `/alive` in production: they are mapped only in the
  Development environment by default.
- Assuming the AppHost runs your app in production: it doesn't.
- Committing real secrets in `appsettings.json` or AppHost literals.

## Sources

- Microsoft Learn: [What is the AppHost?](https://learn.microsoft.com/dotnet/aspire/fundamentals/app-host-overview)
- Microsoft Learn: [Service discovery](https://learn.microsoft.com/dotnet/aspire/service-discovery/overview)
- Microsoft Learn: [External parameters](https://learn.microsoft.com/dotnet/aspire/fundamentals/external-parameters/)
- Microsoft Learn: [Aspire architecture overview](https://learn.microsoft.com/dotnet/aspire/architecture/overview)
- Microsoft Learn: [Inner-loop networking overview](https://learn.microsoft.com/dotnet/aspire/fundamentals/networking-overview)
