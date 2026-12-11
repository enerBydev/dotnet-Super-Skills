---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Router .NET

Carga esta skill primero y después exactamente una skill de dominio. Carga
referencias solo cuando la tarea las necesite.

## 1. Fija el contexto antes de responder

- Ejecuta `dotnet --info` o lee `global.json` para saber qué SDK se usa.
- Lee `<TargetFramework>`/`<TargetFrameworks>` del `.csproj`: decide qué APIs existen.
- Matriz de versiones (ver `shared/versions.yaml` del proyecto, refrescada desde
  la política de soporte oficial): las versiones soportadas son .NET 10 (LTS) y
  .NET 11 (STS). .NET 8 y 9 alcanzaron el fin de soporte el 2026-11-10: si el
  proyecto apunta a ellas, di que están EOL, da primero la guía de actualización
  y solo después responde. Distingue "soportado" de "técnicamente aplicable": el
  material puede seguir aplicando a 8/9, pero eso no es soporte.
- Nunca inventes versiones de paquetes: verifica con `dotnet list package --outdated`
  o https://www.nuget.org.

## 2. Enruta por tarea

| Señal de la tarea | Carga |
| --- | --- |
| C#, async/await, Task/ValueTask, ciclos de vida DI, IOptions, hosting, logging, LINQ, HttpClient | `dotnet-core` |
| Trabajos en segundo plano: BackgroundService/IHostedService, queue workers con Channel<T>, PeriodicTimer, servicio Windows/systemd/contenedor | `dotnet-workers` |
| ASP.NET Core: Program.cs, WebApplication, minimal APIs, middleware, routing, auth, OpenAPI | `dotnet-aspnetcore` |
| Autenticación/autorización, JWT/OIDC, políticas, secretos, data protection, CORS/CSRF, cabeceras de seguridad, rate limiting, HTTPS/HSTS | `dotnet-security` |
| Blazor: render modes, componentes, ciclo de vida, estado, formularios/validación, prerendering | `dotnet-blazor` |
| EF Core: DbContext, migraciones, LINQ a base de datos, N+1, proveedores, seeding | `dotnet-efcore` |
| SignalR: hubs, clientes, grupos, auth de hub, streaming, escalado horizontal, reconexión | `dotnet-signalr` |
| Rendimiento: benchmarking, profiling (dotnet-counters/trace/dump/gcdump), allocations, tuning de GC, flame graphs | `dotnet-perf` |
| gRPC: proto/protobuf, Grpc.Tools, servicios, interceptores, RpcException, canales, deadlines, reintentos, gRPC-Web, transcoding | `dotnet-grpc` |
| xUnit, fixtures, theories, tests de integración, Testcontainers, dotnet test | `dotnet-testing` |
| .NET MAUI: XAML/MVVM, navegación Shell, DI, handlers, CollectionView, trimming/AOT, despliegue móvil | `dotnet-maui` |
| ML.NET, Microsoft.Extensions.AI, IChatClient, embeddings, Semantic Kernel, plugins, function calling, agentes | `dotnet-ai` |
| NuGet: pack/push, versiones de paquete, feeds, símbolos, NuGet.Config, central package management | `dotnet-nuget` |
| .NET Aspire: AppHost, modelo de recursos, service discovery, integraciones, ServiceDefaults, dashboard, despliegue | `dotnet-aspire` |
| Hospedaje y operación en Azure: App Service, Container Apps, Functions, managed identity, Key Vault, slots de despliegue, Application Insights, escalado y coste | `dotnet-cloud` |
| ADO.NET, Dapper, SQL crudo, DbConnection/DbDataReader, pooling, transacciones y reintentos | `dotnet-data` |
| Arquitectura: agregados/contextos delimitados DDD, arquitectura limpia, CQRS, monolito modular frente a microservicios, patrones de resiliencia, estrategia de tests de arquitectura | `dotnet-architecture` |

## 3. Aún sin skill dedicada (dilo, no lo finjas)

Las librerías de terceros de nicho aún no tienen skill dedicada. Para esos temas
usa la documentación oficial en https://learn.microsoft.com/dotnet/ y sé
explícito sobre lo que no verificaste.

## 4. Reglas que aplican en todas partes

1. Respeta el estilo existente y el framework objetivo del proyecto; no
   actualices en silencio.
2. Prefiere LTS para trabajo nuevo en producción salvo que el proyecto ya haya
   fijado STS.
3. Al recomendar una API, indica la versión mínima de .NET que la soporta.
4. Cita la documentación oficial que usaste (subdominio learn.microsoft.com)
   cuando una afirmación dependa de la versión.
5. Si dos skills se solapan, carga la que posee el artefacto principal (p. ej. un
   `.csproj` con consultas EF -> `dotnet-efcore`) y enlaza la otra.
