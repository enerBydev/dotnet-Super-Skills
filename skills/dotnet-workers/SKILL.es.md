---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-workers`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Workers en segundo plano

## Cuándo usarla

- Procesamiento en segundo plano de larga duración: un Worker Service nuevo, un
  `BackgroundService` o un `IHostedService` personalizado.
- Consumir una cola en proceso o `Channel<T>`: capacidad acotada, backpressure,
  varios consumidores.
- Jobs recurrentes: `PeriodicTimer`, `TimeProvider`, procesamiento por lotes.
- Preocupaciones de hosting: shutdown ordenado, cancelación, comportamiento ante
  excepciones, DI con scopes desde un singleton.
- Despliegue como servicio de Windows, servicio systemd o contenedor; health
  checks y observabilidad.

Para fundamentos de ciclos de vida DI, opciones y logging carga `dotnet-core`;
para un endpoint HTTP de salud o un host web carga `dotnet-aspnetcore`; para
colas de trabajo duraderas mantén el worker aquí y trata el cliente del broker
como infraestructura (aún sin skill dedicada).

## Checklist

1. **Ciclo de vida**: los hosted services son singletons: resuelve trabajo
   scoped mediante `IServiceScopeFactory`, un scope por unidad de trabajo.
2. **Cancelación**: acepta el token, pásalo a cada await y no te tragues
   `OperationCanceledException` salvo que la causa sea el shutdown.
3. **Errores**: captura por iteración. Desde .NET 6, una excepción no controlada en
   `ExecuteAsync` detiene el host por defecto.
4. **Shutdown**: mantén el trabajo dentro de `ShutdownTimeout`, drena los
   elementos en vuelo y llama a `base.StopAsync`.
5. **Escalado**: acota la cola antes de añadir consumidores y haz idempotentes los
   handlers.
6. **Despliegue**: elige el host de la plataforma (`AddWindowsService`,
   `AddSystemd`, contenedor) y expón salud más telemetría.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/background-services.md](references/background-services.md) | `BackgroundService` frente a `IHostedService`, ciclo de vida, shutdown ordenado, excepciones, DI con scopes |
| [references/queues-and-channels.md](references/queues-and-channels.md) | Colas `Channel<T>`, capacidad acotada, backpressure, idempotencia, mensajes venenosos |
| [references/scheduling-and-deployment.md](references/scheduling-and-deployment.md) | `PeriodicTimer`, `TimeProvider`, plantilla Worker, Windows/systemd/contenedor, health checks y telemetría |

## Reglas de oro

- Nunca hagas trabajo largo antes del primer `await` en `ExecuteAsync`: retrasa el
  arranque del host.
- Respeta siempre el stopping token; un worker que lo ignora bloquea el shutdown
  hasta el timeout.
- Un hosted service es un singleton: nada de servicios scoped en su constructor.
- Acota toda cola en memoria; las colas sin límite convierten la sobrecarga en OOM.
- Haz idempotentes los elementos de trabajo: reintentos y crashes entregan el
  mismo elemento dos veces.
- Loguea propiedades estructuradas (worker, job id, intento) y emite un contador
  por resultado.
