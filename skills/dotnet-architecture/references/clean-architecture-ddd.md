---
title: Clean architecture and DDD building blocks
skill: dotnet-architecture
tech:
  - architecture
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/architectural-principles
  - https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/ddd-oriented-microservice
  - https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/microservice-domain-model
license: CC-BY-4.0
---

# Clean architecture and DDD building blocks

> Distilled from official documentation with attribution (CC BY 4.0).

The Microsoft architecture guidance samples are older than the current
framework: the web apps guide is .NET 8 (ASP.NET Core 8) and the microservices
guide is .NET 7-era. The architectural ideas are version-independent; do not
copy their package versions into a .NET 10/11 solution.

## Principles that drive the layering

| Principle | What it means in practice |
| --- | --- |
| Separation of concerns | Business rules in their own project, apart from UI and infrastructure |
| Encapsulation | Components expose contracts and hide their internals; no mutable global state |
| Dependency inversion | Dependencies point toward abstractions, not implementation details |
| Explicit dependencies | Constructors declare what a class needs; no hidden service locators |
| Single responsibility | One reason to change per class, layer or service |
| Persistence ignorance | Domain types are unaffected by the persistence technology |

Persistence ignorance is concrete: a domain type should not need a base
class, an interface, a parameterless constructor, virtual properties,
persistence attributes, or a `Save()` method. The docs list those as
violations. EF Core can map POCOs, so the domain does not have to pay for the
ORM.

## Layered (N-layer) vs Clean Architecture

Traditional N-layer (UI -> business logic -> data access) has compile-time
dependencies pointing top to bottom. The business layer ends up depending on
data access details, and testing it often requires a database.

Clean Architecture inverts that: the **Application Core** holds the business
model and the interfaces it needs; **Infrastructure** and **UI** depend on the
core. The UI talks to interfaces defined in the core, and at run time DI wires
in the infrastructure implementations.

```
UI ──────────────► Application Core ◄────────────── Infrastructure
(controllers,        (entities, aggregates,           (EF Core DbContext,
 views, filters,      interfaces, domain services,     repositories,
 middleware)          specifications, domain events)   file/email/HTTP services)

solid arrow = compile-time dependency; UI may reference Infrastructure only
inside the composition root (Program.cs) to register implementations.
```

### What belongs where

| Project | Types |
| --- | --- |
| Application Core | Entities, aggregates, interfaces (abstractions over infrastructure), domain services, specifications, guard clauses and custom exceptions, domain events and handlers, DTOs |
| Infrastructure | `DbContext`, migrations, repository implementations, infrastructure-specific services (`FileLogger`, `SmtpNotifier`, message bus adapters) |
| UI | Controllers or endpoints, filters, middleware, views, view models, `Program.cs`/`Startup` (composition root) |

Rules of thumb:

- If a type mentions a database, a file, an HTTP client or a broker, it is not
  in the core.
- If a type enforces a business rule, it is not in UI or infrastructure.
- The composition root is the only place allowed to know both an interface and
  its implementation.

## Bounded contexts

A bounded context is the explicit boundary within which one domain model and
one ubiquitous language apply. The same real-world identity (a user) can appear
as different models with different attributes in different contexts (Buyer in
ordering, Payer in payments, Customer in support).

- Each context owns its model and its persistence store; other contexts reach
  it through its API or messages, never through its database.
- Do not try to unify terms across contexts; accept that each expert's language
  is valid inside its own boundary.
- A context maps closely to a microservice, but a business context can be
  composed of several physical services. The reverse (several contexts in one
  service) is what gets tangled.
- If two parts need to collaborate constantly, they are probably one context.

## DDD building blocks

| Block | Definition | .NET shape |
| --- | --- | --- |
| Entity | Object defined by identity and continuity, not attributes | Class with an `Id` and behavior |
| Value object | No conceptual identity; describes a characteristic; immutable | `record` or immutable class (`Address`, `Money`) |
| Aggregate | Cluster of entities and value objects that change together as a unit | Root entity + children |
| Aggregate root | The only entry point for updates; guardian of invariants | `Order`, `Buyer` |
| Domain service | Operation that does not fit one entity | Stateless class in the domain |
| Repository | Persistence abstraction for aggregates | Interface in domain, implementation in infra |
| Specification | Encapsulated query/validation rule | `ISpecification<T>` + evaluators |
| Domain event | Something that happened in the domain, in-process | Immutable past-tense class |

### Entities and value objects

An entity implements behavior, not only data: `Order.AddOrderItem(...)`
validates and updates totals instead of the caller mutating a list. A value
object is compared by its values and is immutable; in EF Core, owned types map
them well. Whether a concept is an entity or a value object is contextual: an
address may be a value object in one context and an entity in another.

### Aggregates and their invariants

- The aggregate root is the consistency guardian: all changes go through methods
  on the root, never through child setters.
- The aggregate boundary is drawn from transactional consistency needs. What
  must be consistent in one transaction belongs together.
- Keep aggregates small. One transaction should touch one aggregate; across
  aggregates use eventual consistency via domain events or messaging.
- Do not navigate directly between aggregates: keep a foreign key, not an EF
  navigation property, so a query cannot accidentally load or modify a second
  aggregate through the first.

```csharp
public sealed class Order : Entity, IAggregateRoot
{
    private readonly List<OrderItem> _items = [];
    public IReadOnlyCollection<OrderItem> Items => _items;

    public void AddItem(int productId, decimal price, int units)
    {
        // invariant enforced here, not in the controller
        if (units <= 0) throw new DomainException("Units must be positive.");
        _items.Add(new OrderItem(productId, price, units));
        Total += price * units;
    }

    public decimal Total { get; private set; }
}
```

Pitfalls: an aggregate that is really a whole graph of entities (huge
transactions, lock contention); children mutated from outside; invariants spread
across handler and entity; cross-aggregate consistency assumed to be atomic
without saying so.

### Repositories

Define the repository interface in the domain (or application) around the
aggregate root, not around every table. A repository returns whole aggregates
ready to use and hides the unit of work. Implementation details (DbContext,
queries, transactions) live in Infrastructure and are owned by `dotnet-efcore`.

### Specifications

Use a specification when the same predicate is needed for both querying and
in-memory validation, or when query logic is repeated. Overkill for a one-off
`Where` clause.

## Rich vs anemic model

An anemic model is a set of data bags with getters/setters plus service classes
that hold all behavior: procedural design wearing object-oriented clothes.

- For a simple CRUD service, an anemic persistence model is acceptable and
  cheaper; DDD patterns would add ceremony without value.
- For a domain with complex, changing business rules, keep behavior in the
  entities/aggregates and treat services as coordination.
- A command handler full of `if` rules is a smell: move the rules into the
  aggregate.

## When DDD is overkill

- CRUD with little or no business logic (catalog, admin tables, configuration).
- No domain expert available and the model is not changing.
- A short-lived or exploratory app where the cost of the ubiquitous language
  and the extra boundary work is not repaid.

Apply DDD per bounded context, not per solution: one microservice can be a rich
DDD model while its neighbor stays a simple CRUD service.

## Checklist

1. Does the domain project reference only the framework, never infrastructure?
2. Are aggregate invariants enforced inside root methods, with tests that
   prove each invariant?
3. Is each transaction scoped to one aggregate? Where not, is eventual
   consistency explicit and compensated?
4. Are contexts separated by model and data store, not just folders?
5. Is the model rich where the rules are rich, and simple where they are not?
6. Is persistence ignorance preserved (POCO entities, no ORM base classes)?

## Sources

- Microsoft Learn: [Architectural principles](https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/architectural-principles)
- Microsoft Learn: [Common web application architectures](https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures)
- Microsoft Learn: [Designing a DDD-oriented microservice](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/ddd-oriented-microservice)
- Microsoft Learn: [Designing a microservice domain model](https://learn.microsoft.com/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/microservice-domain-model)
