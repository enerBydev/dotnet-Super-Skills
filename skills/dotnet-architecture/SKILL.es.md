---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-architecture`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Arquitectura

## Cuándo usarla

- Decidir los límites de una solución: una app, un monolito modular o
  microservicios, y qué contextos delimitados existen.
- Montar una solución de Clean Architecture (Application Core, Infrastructure,
  UI) manteniendo el dominio independiente.
- Modelar un dominio rico: agregados, raíces de agregado, objetos de valor,
  servicios de dominio, repositorios.
- Elegir entre CRUD, CQRS simplificado o una separación lectura/escritura CQRS
  más completa.
- Eventos de dominio frente a eventos de integración, consistencia transaccional,
  outbox, consumidores idempotentes, sagas.
- Seleccionar políticas de resiliencia para llamadas que cruzan un límite de
  proceso.
- Planificar la estrategia de tests en los niveles de dominio, aplicación,
  integración, contrato y punta a punta.

Enlaces cruzados: la orquestación con Aspire y ServiceDefaults pertenecen a
`dotnet-aspire`; el hospedaje en Azure, los slots de despliegue y Application
Insights a `dotnet-cloud`; `DbContext`, migraciones y tuning de consultas a
`dotnet-efcore`; la mecánica de xUnit, fixtures y configuración de Testcontainers
a `dotnet-testing`; los ciclos de vida de DI y `IHttpClientFactory` a
`dotnet-core`; auth a `dotnet-security`; middleware a `dotnet-aspnetcore`;
`BackgroundService` a `dotnet-workers`.

## Checklist

1. **Primero los límites**: nombra los contextos delimitados y su lenguaje
   ubicuo; un límite que necesita conversación cruzada constante probablemente
   sea un solo contexto.
2. **Las dependencias apuntan hacia dentro**: el dominio no referencia nada;
   aplicación e infraestructura dependen de él, nunca al revés.
3. **Modelo de consistencia**: ¿qué debe ser atómico (un agregado, una
   transacción) y qué puede ser eventualmente consistente? Dilo antes de
   programar.
4. **Modelo de fallo**: ¿qué pasa si una dependencia va lenta o se cae?
   Timeouts, reintentos solo para operaciones seguras, circuit breaker,
   idempotencia, outbox.
5. **Estrategia de tests**: ¿qué comportamiento demuestran los tests unitarios
   de dominio, cuáles los tests de aplicación con fakes y cuáles necesitan
   infraestructura real?

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/clean-architecture-ddd.md](references/clean-architecture-ddd.md) | Capas frente a limpia, inversión de dependencias, bloques DDD, contextos delimitados, invariantes del agregado, modelo anémico |
| [references/cqrs-and-messaging.md](references/cqrs-and-messaging.md) | Lecturas/escrituras CQRS, handlers y behaviors del pipeline, eventos de dominio frente a integración, outbox, idempotencia, sagas |
| [references/structuring-and-resilience.md](references/structuring-and-resilience.md) | Monolito modular frente a microservicios, propiedad del dato, gateway/BFF, políticas de resiliencia, health checks, capacidad |
| [references/testing-strategy.md](references/testing-strategy.md) | Probar agregados, handlers, repositorios, contratos y flujos punta a punta; fakes frente a infraestructura real |

## Reglas de oro

- Empieza por la estructura más simple que mantenga honesto el modelo de
  negocio: un dominio rico es para reglas complejas, no para cada servicio CRUD.
- El dominio no depende de la infraestructura; los detalles de persistencia
  viven en Infrastructure y llegan al dominio a través de interfaces que él
  posee.
- Una raíz de agregado por transacción: los invariantes se cumplen dentro del
  agregado, no en el controlador ni en el handler.
- Los eventos de dominio son en proceso; los eventos de integración cruzan un
  límite y siempre son asíncronos.
- Todo lo que se reintente debe ser idempotente o deduplicarse: los reintentos
  sin idempotencia convierten un parpadeo en pedidos duplicados.
- No descompongas en microservicios antes de conocer los límites: un monolito
  modular suele ser el primer paso más barato.
