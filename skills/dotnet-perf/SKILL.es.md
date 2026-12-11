---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-perf`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Rendimiento

## Cuándo usarla

- Algo va lento, asigna demasiado o se detiene: mide, profilea, corrige, vuelve a medir.
- Escribir benchmarks o gates de regresión para un hot path o una librería.
- CPU alta, crecimiento de memoria, pausas de GC, churn de LOH, thread pool starvation.
- Elegir el modo de GC o ajustes de memoria para un servicio o un contenedor.
- Leer contadores, trazas, dumps o flame graphs.

No aquí: consultas lentas de EF Core (carga `dotnet-efcore`), bugs de async/ciclos
de vida DI (`dotnet-core`), configuración del framework de test (`dotnet-testing`).

## Checklist

1. Reproduce con una carga realista. Anota el escenario y la métrica (latencia,
   throughput, bytes asignados) antes de tocar código.
2. Registra una baseline: misma máquina, misma configuración, build Release, sin
   debugger conectado. Guarda el número.
3. Localiza el coste: `dotnet-counters` primero, `dotnet-trace` para el hot path,
   `dotnet-gcdump`/`dotnet-dump` para memoria.
4. Cambia una cosa, repite la misma medición y compara distribuciones, no una
   sola ejecución.
5. Verifica con los mismos contadores o benchmark y busca regresiones en otros sitios.
6. Elimina la instrumentación temporal o déjala detrás de un flag antes de publicar.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/benchmarking.md](references/benchmarking.md) | Escribir o ejecutar benchmarks, BenchmarkDotNet, comparar antes/después |
| [references/profiling-diagnostics.md](references/profiling-diagnostics.md) | Contadores, trazas, dumps, gcdump, EventPipe, OpenTelemetry, flame graphs |
| [references/allocations-and-gc.md](references/allocations-and-gc.md) | Puntos calientes de asignación, Span/ArrayPool/pooling, modos de GC, LOH |

## Reglas de oro

- Sin medición no hay optimización: profilea o mide primero.
- Solo Release: los builds Debug cambian inlining, comprobaciones de límites y asignaciones.
- Optimiza el hot path; el código frío no necesita ingenio.
- Menos asignaciones suele ganar a los microtrucos: el coste del GC crece con el
  volumen asignado y el superviviente.
- El modo de GC es un ajuste de despliegue, no la cura de una fuga.
- El pooling retiene memoria: adopta `ArrayPool`/`ObjectPool` solo con datos.
- No llames a `GC.Collect()` en código de aplicación.
- Un benchmark que no puede fallar (sin baseline, sin comparación) es una demo.
