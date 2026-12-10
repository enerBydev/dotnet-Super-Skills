---
name: dotnet
description: >
  Entry point for any .NET task. Pins the target framework and routes to the right
  stack skill (core, ASP.NET Core, Blazor, EF Core, SignalR, testing, AI, NuGet,
  Aspire). Úsala para cualquier trabajo con .NET, C#, un
  .csproj/.sln, elegir versión LTS/STS o decidir qué skill cargar.
metadata:
  tech:
    - dotnet
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# .NET router

Load this skill first, then exactly one domain skill. Load references only when
the task needs them.

## 1. Pin the context before answering

- Run `dotnet --info` or read `global.json` to know the SDK in use.
- Read `<TargetFramework>`/`<TargetFrameworks>` from the `.csproj` - it decides
  which APIs exist.
- Version matrix (see the project `shared/versions.yaml`, refreshed from the
  official support policy): supported versions are .NET 10 (LTS) and .NET 11
  (STS). .NET 8 and 9 reached end of support on 2026-11-10: if the project
  targets them, say they are EOL, give upgrade-first guidance and only then
  answer. Distinguish "supported" from "technically applicable": the material
  may still apply to 8/9, but that is not support.
- Never invent package versions: verify with `dotnet list package --outdated`
  or https://www.nuget.org.

## 2. Route by task

| Task signal | Load |
| --- | --- |
| C#, async/await, Task/ValueTask, DI lifetimes, IOptions, hosting, logging, LINQ, HttpClient | `dotnet-core` |
| Background jobs: BackgroundService/IHostedService, queue workers with Channel<T>, PeriodicTimer, Windows service/systemd/container | `dotnet-workers` |
| ASP.NET Core: Program.cs, WebApplication, minimal APIs, middleware, routing, auth, OpenAPI | `dotnet-aspnetcore` |
| Authentication/authorization, JWT/OIDC, policies, secrets, data protection, CORS/CSRF, security headers, rate limiting, HTTPS/HSTS | `dotnet-security` |
| Blazor: render modes, components, lifecycle, state, forms/validation, prerendering | `dotnet-blazor` |
| EF Core: DbContext, migrations, LINQ to database, N+1, providers, seeding | `dotnet-efcore` |
| SignalR: hubs, clients, groups, hub auth, streaming, scale-out, reconnect | `dotnet-signalr` |
| Performance: benchmarking, profiling (dotnet-counters/trace/dump/gcdump), allocations, GC tuning, flame graphs | `dotnet-perf` |
| gRPC: proto/protobuf, Grpc.Tools, services, interceptors, RpcException, channels, deadlines, retries, gRPC-Web, transcoding | `dotnet-grpc` |
| xUnit, fixtures, theories, integration tests, Testcontainers, dotnet test | `dotnet-testing` |
| .NET MAUI: XAML/MVVM, Shell navigation, DI, handlers, CollectionView, trimming/AOT, mobile deployment | `dotnet-maui` |
| ML.NET, Microsoft.Extensions.AI, IChatClient, embeddings, Semantic Kernel, plugins, function calling, agents | `dotnet-ai` |
| NuGet: pack/push, package versions, feeds, symbols, NuGet.Config, central package management | `dotnet-nuget` |
| .NET Aspire: AppHost, resource model, service discovery, integrations, ServiceDefaults, dashboard, deployment | `dotnet-aspire` |
| Azure hosting and operations: App Service, Container Apps, Functions, managed identity, Key Vault, deployment slots, Application Insights, scaling and cost | `dotnet-cloud` |
| ADO.NET, Dapper, raw SQL, DbConnection/DbDataReader, pooling, transactions and retries | `dotnet-data` |
| Architecture: DDD aggregates/bounded contexts, clean architecture, CQRS, modular monolith vs microservices, resilience patterns, architecture test strategy | `dotnet-architecture` |

## 3. No dedicated skill yet (say it, don't fake it)

Niche third-party libraries have no dedicated skill yet. For those topics, use
the official documentation at https://learn.microsoft.com/dotnet/ and be
explicit about what you did not verify.

## 4. Rules that apply everywhere

1. Match the project's existing style and target framework; don't upgrade
   silently.
2. Prefer LTS for new production work unless the project already pinned STS.
3. When recommending an API, state the minimum .NET version that supports it.
4. Cite the official docs you used (learn.microsoft.com subdomain) when a
   claim is version-sensitive.
5. If two skills overlap, load the one that owns the main artifact (e.g. a
   `.csproj` with EF queries -> `dotnet-efcore`) and cross-link the other.
