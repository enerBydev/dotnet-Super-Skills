---
title: CQRS, domain events and messaging
skill: dotnet-architecture
tech:
  - architecture
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/apply-simplified-microservice-cqrs-ddd-patterns
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/cqrs-microservice-reads
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/domain-events-design-implementation
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/microservice-application-layer-implementation-web-api
  - https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/integration-event-based-microservice-communications
  - https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/subscribe-events
license: CC-BY-4.0
---

# CQRS, domain events and messaging

> Distilled from official documentation with attribution (CC BY 4.0).

The Microsoft microservices guidance is a .NET 7-era eBook and its
eShopOnContainers sample is not production-ready. Use it for the patterns, not
as a project template, and do not copy its package versions.

## CQS and CQRS

- **CQS** (method level): a method either returns state (query) or mutates
  state (command), never both.
- **CQRS** (architecture level): separate the models and code paths for reads
  and writes. The minimum is two logical models over the same database; a fuller
  version uses different stores or event sourcing for writes.

The docs' sample uses the simplest form: one database, two logical models -
DDD aggregates and transactions for writes, free-form queries for reads.

| Level | Shape | Cost |
| --- | --- | --- |
| CRUD | One model for everything | Lowest |
| Simplified CQRS | Commands through the domain, queries bypass it | Low |
| CQRS + separate read store | Denormalized read database/projection | Medium-high |
| CQRS + event sourcing | Events as the write model | High |

Start at the lowest level that solves the problem. Separate read stores and
event sourcing are for scale or audit needs, not defaults.

## Commands

A command is an imperative request to change state (`CreateOrderCommand`). It
is a DTO: data plus intent, no behavior, ideally immutable. It is handled by
exactly one receiver, unlike an event.

### Command handlers

A handler is application-layer coordination:

1. Receive the command.
2. Validate it (or let a pipeline behavior do it).
3. Load or create the aggregate root.
4. Call methods on the aggregate with the command data.
5. Persist through the unit of work / repository.

```csharp
public sealed class CreateOrderHandler(IOrderRepository orders)
    : IRequestHandler<CreateOrderCommand, Guid>
{
    public async Task<Guid> Handle(CreateOrderCommand cmd, CancellationToken ct)
    {
        var order = new Order(cmd.CustomerId, cmd.Address); // invariants in domain
        foreach (var line in cmd.Items) order.AddItem(line.ProductId, line.Price, line.Units);
        await orders.AddAsync(order, ct);
        await orders.UnitOfWork.SaveEntitiesAsync(ct);
        return order.Id;
    }
}
```

Rules:

- No business rules in the handler. If it grows an `if` forest, move logic into
  the aggregate or a domain service.
- One aggregate per handler transaction. Cross-aggregate effects go through
  domain events or integration events.
- Validate at the edge and in the domain: model binding/validation for shape,
  aggregate for invariants. Never trust the client for business rules.

## Pipeline behaviors

A mediator pipeline lets you apply cross-cutting concerns around every handler:
validation, logging, transaction, idempotency, metrics. The docs' sample uses
MediatR behaviors for logging and validation.

- Behavior order matters: validation before the handler, transaction and
  idempotency around it, logging outermost.
- Keep behaviors generic and small; a behavior with business logic is a hidden
  handler.
- One behavior per concern, registered explicitly.
- Library choice is yours: the Microsoft sample uses MediatR (open-source
  mediator). Check the current version and license of any mediator before
  adopting it; a minimal dispatcher over `IServiceProvider` has no third-party
  dependency.

## Queries

Queries are idempotent and do not need the aggregate constraints of the write
model. The docs' read side uses Dapper with hand-written SQL returning view
models.

- Return DTOs shaped for the client, not domain entities.
- Prefer projection and `AsNoTracking` when EF Core is the query tool (details in
  `dotnet-efcore`).
- Dynamic view models are quick early but lose Swagger contract clarity;
  explicit DTO records are better for public APIs.
- Never mutate through the query side.

## Domain events vs integration events

| | Domain event | Integration event |
| --- | --- | --- |
| Scope | Inside one domain/process | Across bounded contexts, services or apps |
| Transport | In-memory dispatcher | Message broker / event bus |
| Timing | Immediately, within the domain transaction | Only after the transaction commits |
| Delivery | Zero or n handlers in-process | Asynchronous, at-least-once |
| Naming | Past tense (`OrderStartedDomainEvent`) | Past tense (`OrderStartedIntegrationEvent`) |

Both are immutable data classes. The difference is their purpose and
implementation, not their semantics.

### Domain events

Use them to express side effects across aggregates explicitly, so adding a
reaction does not require editing the aggregate that raised it.

- The domain raises the event (add it to a collection on the entity); the
  application layer handles it.
- Handlers live in the application layer when they use repositories or other
  infrastructure.
- Dispatch deferred, right before or right after `SaveChanges`:
  - before commit: side effects join the same transaction (simplest with EF Core
    and a relational database), but the handlers run inside it;
  - after commit: multiple transactions, eventual consistency and compensatory
    actions required.
- A domain event handler may publish an integration event once the state is
  persisted.
- Event handlers must be idempotent: an event can be delivered zero or n times.

## Integration events and the event bus

- Always asynchronous across service boundaries; never an in-process call
  pretending to be messaging.
- Define events per producer/consumer. Do not share a common integration-event
  library across microservices: it couples them to one event definition, the
  same reason you don't share a domain model. Share only the bus abstraction or
  a serializer if needed.
- Publish only after the data is committed. Otherwise consumers see an event for
  a transaction that never happened.
- Consumers must tolerate duplicates, out-of-order delivery, and redelivery.

```csharp
public sealed record OrderStartedIntegrationEvent(Guid OrderId, Guid BuyerId) : IntegrationEvent;
```

## Outbox: atomic database + event publication

The problem: the database commit and the broker publish are two systems, so a
crash between them loses or invents events. Distributed transactions across
database and broker are not the answer (CAP: choose availability and partition
tolerance, de-emphasize strong consistency).

The outbox pattern:

1. In one local transaction: update domain state and insert the integration
   event into an outbox table (state `ready`).
2. After commit, publish the event to the bus.
3. Mark it `published` in another local transaction.

If publishing fails, the event stays `ready` and a background worker retries.
This gives at-least-once delivery, so the consumer side must deduplicate.
Full event sourcing is an alternative, but it is a much larger architectural
commitment.

## Idempotent consumers and deduplication

An event is delivered at least once, so processing it twice must be harmless:

- Make the operation naturally idempotent ("set price to 25", not "add 5").
- Or record processed message IDs in the same transaction as the side effect,
  and skip duplicates.
- Use a stable event ID (not a new GUID generated on each retry).
- Deduplicate at transport level when available, and at application level for
  business effects: both.
- Commands that are not idempotent can be wrapped with an identity
  (`IdentifiedCommand<T,R>` in the docs' sample) that checks a request table.

## Eventual consistency

Between aggregates and services, changes become visible later. Design for it:

- Tell the user what happened: return `202 Accepted` or a pending status, and
  expose a way to check the result.
- Keep read models that may lag acceptable to the business: show "processing"
  rather than stale wrong data.
- Define compensation for failures after partial success.
- Ask the domain expert whether atomicity is truly required. If it always is,
  the aggregate may be too small or wrongly drawn.

## Sagas and process managers

A saga/process manager coordinates a long-running business process across
services with local transactions and compensating actions:

- Subscribe to events, keep a state machine, send the next command.
- Every step needs an idempotent handler and a timeout policy.
- Compensate for completed steps when a later step fails (cancel order, refund).
- Persist saga state (and use a durable transport) so a restart resumes it.
- The docs point to higher-level buses (NServiceBus, MassTransit, Brighter) for
  sagas; building one on a raw queue is possible but costly.

Keep sagas for processes that truly span services and time. A single aggregate
transaction does not need one.

## Pitfalls

| Smell | Consequence |
| --- | --- |
| CQRS with two databases before any need | Complexity, consistency bugs |
| Domain event published before commit | Consumers act on rolled-back data |
| Event handler with side effects but no idempotency | Duplicate orders/payments |
| Shared integration-event library across services | Coupled deployment and model |
| Async command with no result channel | "Fire and forget" business ops |
| Business rules inside a command handler | Untestable, duplicated domain logic |

## Checklist

1. Is the CQRS level justified by an actual need (read shape, scale, audit)?
2. Do handlers only coordinate, with rules living in aggregates?
3. Are behaviors ordered and each one single-purpose?
4. Are domain events raised inside the aggregate and dispatched deliberately
   before or after commit?
5. Does every integration event have an outbox or equivalent guarantee?
6. Is every consumer idempotent, with a stable event identity?
7. Is eventual consistency visible to the user and compensated on failure?

## Sources

- Microsoft Learn: [Tackling Business Complexity in a Microservice with DDD and CQRS Patterns](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/)
- Microsoft Learn: [Applying simplified CQRS and DDD patterns in a microservice](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/apply-simplified-microservice-cqrs-ddd-patterns)
- Microsoft Learn: [Implement reads/queries in a CQRS microservice](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/cqrs-microservice-reads)
- Microsoft Learn: [Domain events: design and implementation](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/domain-events-design-implementation)
- Microsoft Learn: [Implementing the microservice application layer using the Web API](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/microservice-application-layer-implementation-web-api)
- Microsoft Learn: [Implementing event-based communication between microservices (integration events)](https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/integration-event-based-microservice-communications)
- Microsoft Learn: [Subscribing to events](https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/subscribe-events)
