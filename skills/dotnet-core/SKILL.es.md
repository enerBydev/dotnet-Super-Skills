---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-core`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# .NET core (C#, BCL, DI, hosting)

## Cuándo usarla

- Corrección de async/await, deadlocks, cancelación, paralelismo.
- Registro en DI, ciclos de vida y el patrón de opciones.
- Generic host, configuración, logging, servicios en segundo plano.
- LINQ, colecciones, HttpClient y problemas comunes de rendimiento del BCL.

Para lo específico de web (middleware, endpoints, enlace de modelos de auth)
carga `dotnet-aspnetcore`; para consultas a base de datos carga `dotnet-efcore`.

## Checklist antes de proponer código

1. ¿TFM conocido? Muchas APIs "mejores" solo existen en TFMs más nuevos.
2. ¿El método está en un hot path? Entonces considera allocations (`ValueTask`,
   `Span<T>`, `ArrayPool<T>`), pero mide primero.
3. ¿Hace E/S? Entonces debe ser async y aceptar un `CancellationToken`.
4. ¿Se resuelve un servicio desde DI? Revisa el grafo de ciclos de vida por
   dependencias cautivas antes de publicar.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/async-await.md](references/async-await.md) | Deadlocks, `async void`, `ValueTask`, cancelación, paralelismo |
| [references/dependency-injection.md](references/dependency-injection.md) | Ciclos de vida, `IOptions`, keyed services, `IHttpClientFactory`, scopes |
| [references/hosting-configuration-logging.md](references/hosting-configuration-logging.md) | Generic host, precedencia de configuración, validación de opciones, logging, shutdown ordenado |
| [references/linq.md](references/linq.md) | Ejecución diferida, `IQueryable`, `Any` frente a `Count`, agrupación, proyección, N+1 |

| [references/csharp-language-features.md](references/csharp-language-features.md) | Análisis de flujo nullable, records, pattern matching, primary constructors, collection expressions |
| [references/spans-and-memory.md](references/spans-and-memory.md) | `Span<T>` frente a `Memory<T>`, reglas de `ref struct`, `stackalloc`, parsing con spans, límites async, `IMemoryOwner<T>` |
| [references/generics.md](references/generics.md) | Restricciones, varianza, generic math, inferencia de tipos |
| [references/source-generators.md](references/source-generators.md) | Generador frente a analyzer, `IIncrementalGenerator`, `[GeneratedRegex]`, `JsonSerializerContext`, `[LoggerMessage]` |
| [references/memory-management.md](references/memory-management.md) | Generaciones y raíces del GC, finalizers frente a `IDisposable`, `WeakReference<T>`, `GC.KeepAlive` |

## Reglas de oro

- Nunca bloquees sobre código async (`.Result`, `.Wait()`); produce deadlock
  bajo un `SynchronizationContext` y agota el thread pool.
- Toda API async pública recibe un `CancellationToken` y lo propaga.
- No captures servicios scoped en singletons.
- Valida las opciones al arrancar, no en la primera petición.
