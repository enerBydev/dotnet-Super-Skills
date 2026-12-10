---
name: dotnet-architecture
description: >
  Software architecture for .NET solutions: clean architecture and layering, DDD
  building blocks (bounded context, aggregate root, entity, value object, domain
  service, repository, specification), CQRS commands and queries, domain vs
  integration events, outbox, eventual consistency, sagas, modular monolith vs
  microservices, API gateway/BFF, resilience (timeout, retry, circuit breaker,
  bulkhead) and architecture-level test strategy. Úsala para arquitectura limpia,
  capas, DDD, contextos delimitados, agregados, CQRS, eventos de dominio,
  monolito modular, microservicios, resiliencia y estrategia de tests.
metadata:
  tech:
    - architecture
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Architecture

## When to use

- Deciding the boundaries of a solution: one app, a modular monolith or
  microservices, and which bounded contexts exist.
- Laying out a Clean Architecture solution (Application Core, Infrastructure,
  UI) and keeping the domain independent.
- Modeling a rich domain: aggregates, aggregate roots, value objects, domain
  services, repositories.
- Choosing between CRUD, simplified CQRS or a fuller CQRS read/write split.
- Domain events vs integration events, transactional consistency, outbox,
  idempotent consumers, sagas.
- Selecting resilience policies for calls that cross a process boundary.
- Planning the test strategy across domain, application, integration,
  contract and end-to-end levels.

Cross-links: Aspire orchestration and ServiceDefaults belong to
`dotnet-aspire`; Azure hosting, deployment slots and Application Insights to
`dotnet-cloud`; `DbContext`, migrations and query tuning to `dotnet-efcore`;
xUnit mechanics, fixtures and Testcontainers setup to `dotnet-testing`;
DI lifetimes and `IHttpClientFactory` to `dotnet-core`; auth to
`dotnet-security`; middleware to `dotnet-aspnetcore`; `BackgroundService`
to `dotnet-workers`.

## Checklist

1. **Boundaries first**: name the bounded contexts and their ubiquitous
   language; a boundary that needs constant cross-talk is probably one context.
2. **Dependencies point inward**: the domain references nothing; application
   and infrastructure depend on it, never the reverse.
3. **Consistency model**: what must be atomic (one aggregate, one transaction)
   and what is allowed to be eventually consistent? Say it before coding.
4. **Failure model**: what happens when a dependency is slow or down? Timeouts,
   retries only for safe operations, circuit breaker, idempotency, outbox.
5. **Test strategy**: which behavior is proven by domain unit tests, which by
   application tests with fakes, which needs real infrastructure?

## References

| File | Load when |
| --- | --- |
| [references/clean-architecture-ddd.md](references/clean-architecture-ddd.md) | Layered vs clean, dependency inversion, DDD building blocks, bounded contexts, aggregate invariants, anemic model |
| [references/cqrs-and-messaging.md](references/cqrs-and-messaging.md) | CQRS reads/writes, handlers and pipeline behaviors, domain vs integration events, outbox, idempotency, sagas |
| [references/structuring-and-resilience.md](references/structuring-and-resilience.md) | Modular monolith vs microservices, data ownership, gateway/BFF, resilience policies, health checks, capacity |
| [references/testing-strategy.md](references/testing-strategy.md) | Testing aggregates, handlers, repositories, contracts and end-to-end flows; fakes vs real infrastructure |

## Golden rules

- Start with the simplest structure that keeps the business model honest: a
  rich domain is for complex rules, not for every CRUD service.
- The domain has no dependency on infrastructure; persistence details live in
  Infrastructure and reach the domain through interfaces it owns.
- One aggregate root per transaction: invariants are enforced inside the
  aggregate, not in the controller or handler.
- Domain events are in-process; integration events cross a boundary and are
  always asynchronous.
- Anything retried must be idempotent or deduplicated: retries without
  idempotency turn a blip into duplicate orders.
- Don't decompose into microservices before the boundaries are known: a
  modular monolith is usually the cheaper first step.
