---
title: Structuring services and resilience
skill: dotnet-architecture
tech:
  - architecture
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures
  - https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/data-sovereignty-per-microservice
  - https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/identify-microservice-domain-model-boundaries
  - https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/direct-client-to-microservice-communication-versus-the-api-gateway-pattern
  - https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/partial-failure-strategies
  - https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-circuit-breaker-pattern
  - https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-http-call-retries-exponential-backoff-polly
license: CC-BY-4.0
---

# Structuring services and resilience

> Distilled from official documentation with attribution (CC BY 4.0).

The Microsoft microservices eBook is .NET 7-era and its sample is not
production-ready. The architecture advice holds; the code samples (including
their Polly syntax) are old, so verify library APIs against current docs.

## Monolith, modular monolith or microservices

| | Monolith | Modular monolith | Microservices |
| --- | --- | --- | --- |
| Deployment | One unit | One unit, strong internal modules | Many independent services |
| Boundaries | Folders/namespaces | Modules with enforced dependencies | Process + data boundaries |
| Data | One database | One database, schema per module | Database per service |
| Transactions | Local ACID | Local ACID | Eventual consistency |
| Ops cost | Low | Low-medium | High (gateways, messaging, observability) |
| Scales as | Whole app | Whole app (or extract hot modules) | Per service |

The docs recommend the monolith when you don't yet know the natural boundaries,
when independent feature slices can't be delivered independently, or when
cloning the whole instance is cheap. Microservices bring benefits at the cost of
event bus handling, message resiliency, eventual consistency and much more
infrastructure. The path is usually monolith -> modular monolith -> extract
microservices once boundaries and pressure are real.

### Modular monolith

- One deployable, modules that mirror bounded contexts (one project or
  namespace per module).
- Modules communicate through explicit interfaces or in-process events, never
  by reaching into each other's internals or tables.
- Enforce boundaries with project references and tests (a module must not
  reference another module's domain types).
- Keep each module's EF model separate; no cross-module navigation properties.
- It is the cheapest place to discover boundaries before paying the distributed
  system tax.

## Microservices: boundaries and data ownership

- Size by business capability and cohesion, not by "as small as possible". If
  two services need to collaborate constantly, they are probably one.
- Each service owns its domain model **and** its data. Other services access it
  only through its API (REST, gRPC) or messaging (AMQP), never its database.
  Encapsulating data is what lets each service evolve its schema independently.
- The same entity can exist in several contexts with different attributes and
  the same identity; do not share one model across services.
- Distributed data means no single ACID transaction across services: you must
  design eventual consistency (see [cqrs-and-messaging.md](cqrs-and-messaging.md)).
- Polyglot persistence is allowed and common, but each store adds operational
  cost.
- A service must be autonomous: if it cannot serve a request without a
  synchronous call to another service, the boundary is suspect.
- Cross-cutting: observability and correlation IDs are mandatory once calls
  cross processes (hosting and telemetry details in `dotnet-cloud`).

### Shared database is not integration

A single database shared by several apps creates hidden coupling: schema
changes require coordinated deployments, and every service can corrupt the
others' data. Prefer API/message integration. When you must share during a
migration, quarantine it as a documented legacy boundary.

## API gateway and BFF

Direct client-to-microservice calls cause coupling (clients know internal
endpoints), many round trips, a larger attack surface and duplicated
cross-cutting concerns in every service.

An API gateway sits between clients and services and provides:

- reverse proxy/routing (single entry point),
- request aggregation for a screen that needs several services,
- cross-cutting concerns: auth, SSL termination, caching, retries, rate
  limiting, logging/tracing, header and claim transformation.

The BFF (Backend for Frontend) variant creates one gateway per client type
(mobile, web, SPA) so each facade fits its client. Do not build one giant
gateway aggregating every service: it becomes a monolith and couples the whole
system. Segregate by client and by business boundary.

Drawbacks to accept: extra network hop, additional single point of failure,
possible bottleneck, and maintenance cost if it contains custom aggregation
logic. If it only does routing/security (for example API Management), the cost
is lower.

## Resilience: assume partial failure

Resiliency is the ability to recover and keep working, not the absence of
failure. In a distributed system, some dependency will be slow or down. Design
for it:

| Strategy | Purpose | Caveat |
| --- | --- | --- |
| Asynchronous messaging | Break synchronous chains between internal services | Eventual consistency |
| Timeout | Never wait indefinitely; free resources | Too short causes false failures |
| Retry with exponential backoff + jitter | Survive transient faults | Can amplify an outage without a breaker |
| Circuit breaker | Stop calling a failing dependency | Must handle its "open" exception |
| Bulkhead | Limit concurrent/queued calls | Needs capacity planning |
| Fallback | Cached/default response when a call fails | Fine for queries, hard for commands |
| Limit queued requests | Shed load early under saturation | Choose rejection policy |

Guidance from the docs:

- Prefer asynchronous (message-based) communication across internal services
  over long chains of synchronous HTTP calls; a chain of sync calls is a common
  cause of outages.
- Always use timeouts: clients must not block indefinitely.
- Retry only transient errors, with exponential backoff, and add jitter so many
  clients don't retry in lockstep. Retrying everything turns a blip into a
  self-inflicted denial of service.
- Pair retries with a circuit breaker. Retry logic must abandon attempts when
  the breaker says the fault is not transient.
- Keep the circuit breaker aware of what it protects: it opens after a
  configurable number of consecutive failures and stays open for a period
  before half-opening.
- Bulkhead is a parallelization throttle (semaphore + optional queue). It sheds
  load before execution, often faster than a breaker that waits for failures,
  and its fullness metrics can drive autoscaling.

### Composing policies

Order matters:

```
total timeout (outermost)
  └─ retry
      └─ circuit breaker
          └─ attempt timeout (per try)
              └─ call
```

A retry outside a breaker retries into an open circuit; a total timeout outside
retry bounds the whole operation including waits. Do not stack retries at every
level (client, gateway, service): retry storms multiply.

### Idempotency

Retries and at-least-once messages repeat operations:

- `GET`, `PUT`, `DELETE` are idempotent by HTTP semantics; `POST` is not by
  default.
- For `POST`, accept an idempotency key from the client, store it with the
  result, and return the stored result for duplicates.
- For message consumers, deduplicate by event ID in the same transaction as the
  side effect ([cqrs-and-messaging.md](cqrs-and-messaging.md)).
- Never retry a non-idempotent operation (charge a card, create an order)
  blindly.

### Polly and the standard resilience handler

- Polly is the .NET resilience library: retry, circuit breaker, timeout,
  bulkhead, fallback.
- `Microsoft.Extensions.Http.Resilience` integrates it with
  `IHttpClientFactory` and provides `AddStandardResilienceHandler()`, which
  composes the common HTTP policies (rate limiter, total timeout, retry,
  circuit breaker, attempt timeout) with sensible defaults.
- Aspire's `ServiceDefaults` already registers resilience for outgoing HTTP
  calls: keep the policy there, not duplicated per client (details in
  `dotnet-aspire`).
- The docs' Polly code uses the classic policy API (`WaitAndRetryAsync`,
  `CircuitBreakerAsync`); newer Polly releases expose resilience pipelines, so
  match the API to the version you actually reference.
- Don't invent package versions: check NuGet before pinning.

## Health checks

- **Liveness**: is the process alive and not deadlocked? It must not check
  external dependencies, or a dependency outage restarts healthy pods.
- **Readiness**: can the app serve traffic (dependencies reachable)? Used by
  load balancers and deployment gates.
- Expose them on separate endpoints, protect them (host filtering/auth), and
  keep them cheap.
- Orchestration (`/health`, `/alive`, probes) is owned by `dotnet-aspire` and
  `dotnet-cloud`; this skill only decides what they should mean.

## Capacity

- Measure before scaling: load test real endpoints and watch latency,
  throughput, error rate and saturation.
- Scale up (bigger instance) first for simplicity; scale out (more instances)
  when state allows and the bottleneck is parallel. The docs describe both.
- Watch the real limits: database connections, thread pool, queue length,
  downstream quotas. Autoscaling an app that saturates its database just moves
  the failure.
- Bound queues and apply backpressure; unbounded work queues are a memory
  outage waiting to happen.
- Set resource requests/limits and budget for the gateway, broker and
  observability stack, not only the services.

## Checklist

1. Can you name each bounded context and what data it owns?
2. Is the deployment shape (monolith, modular, services) justified by actual
   constraints, not fashion?
3. Does any service read another service's database directly? If yes, fix it or
   document it as debt.
4. Is there a gateway/BFF only where clients actually need one, split per
   client type?
5. Does every outbound call have a timeout, and retries only where safe?
6. Are retries backed by a circuit breaker and jittered backoff?
7. Is every retried or messaged operation idempotent or deduplicated?
8. Do liveness probes avoid external dependencies, and readiness probes check
   them?
9. Has capacity been measured, including the database and broker limits?

## Sources

- Microsoft Learn: [Common web application architectures](https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures)
- Microsoft Learn: [Data sovereignty per microservice](https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/data-sovereignty-per-microservice)
- Microsoft Learn: [Identifying domain-model boundaries for each microservice](https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/identify-microservice-domain-model-boundaries)
- Microsoft Learn: [The API gateway pattern versus direct client-to-microservice communication](https://learn.microsoft.com/dotnet/architecture/microservices/architect-microservice-container-applications/direct-client-to-microservice-communication-versus-the-api-gateway-pattern)
- Microsoft Learn: [Strategies for handling partial failure](https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/partial-failure-strategies)
- Microsoft Learn: [Implementing the Circuit Breaker pattern](https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-circuit-breaker-pattern)
- Microsoft Learn: [Implement HTTP call retries with exponential backoff with Polly](https://learn.microsoft.com/dotnet/architecture/microservices/implement-resilient-applications/implement-http-call-retries-exponential-backoff-polly)
