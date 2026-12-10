---
title: Architecture-level test strategy
skill: dotnet-architecture
tech:
  - architecture
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures
  - https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/test-aspnet-core-services-web-apps
license: CC-BY-4.0
---

# Architecture-level test strategy

> Distilled from official documentation with attribution (CC BY 4.0).

This reference decides *what* to test at each architectural level. xUnit
mechanics, fixtures, theories and Testcontainers wiring are owned by
`dotnet-testing`; `DbContext` and provider behavior by `dotnet-efcore`.

## The levels and what each proves

| Level | Proves | Speed | Infrastructure |
| --- | --- | --- | --- |
| Domain unit tests | Invariants, value objects, domain events, calculations | ms | None |
| Application tests with fakes | Use-case orchestration, handler results, pipeline behaviors | ms | None (fakes) |
| Integration tests | Persistence mapping, SQL, serialization, DI wiring, API contract | seconds | Real DB/broker (Testcontainers) |
| Contract tests | Producer and consumer agree on message/HTTP shape | seconds | None or broker |
| End-to-end | A user scenario works across deployed services | minutes | Whole system |

The docs describe four categories for microservices: unit tests, integration
tests, functional tests per microservice, and service (end-to-end) tests that
need the whole application started (for example with `docker-compose up`).

Write many fast tests, fewer slow ones. Integration tests are orders of
magnitude slower than unit tests: limit how many you write and run.

## Domain unit tests

Test aggregates through their public behavior, not private state:

- Arrange: build a valid aggregate via constructor/factory methods.
- Act: call one root method.
- Assert: resulting state, raised domain events, and the exception for each
  violated invariant.

```csharp
[Fact]
public void AddItem_rejects_non_positive_units()
{
    var order = Order.Create(Guid.NewGuid(), new Address("Main", "Madrid", "28001", "ES"));
    Assert.Throws<DomainException>(() => order.AddItem(productId: 1, price: 10m, units: 0));
}

[Fact]
public void AddItem_updates_total_and_raises_event()
{
    var order = Order.Create(Guid.NewGuid(), new Address("Main", "Madrid", "28001", "ES"));
    order.AddItem(productId: 1, price: 10m, units: 2);

    Assert.Equal(20m, order.Total);
    Assert.Contains(order.DomainEvents, e => e is OrderItemAddedDomainEvent);
}
```

Guidelines:

- One behavior per test; name it with the rule (`AddItem_rejects...`).
- Test value objects for equality, validation and normalization.
- Test invariants from the outside; do not test getters/setters.
- Use builders for complex aggregates; keep the valid baseline in one place.

## Application tests with fakes

Handlers orchestrate; test that orchestration without a database:

- Fake the repository interfaces (hand-written fakes or a mocking library),
  not the aggregate.
- Assert the command result and the aggregate state/events passed to the
  repository.
- Test pipeline behaviors separately: validation rejects before the handler,
  transaction behavior rolls back on exception, idempotency skips duplicates.
- Use the mediator in the test when the behavior is part of the scenario, or
  call the handler directly when testing the handler alone.
- Prefer fakes over mocks for repositories: they encode behavior (in-memory
  list, unit of work) and stay readable.

Don't test that EF Core saves; that is the integration level's job.

## Integration tests with real infrastructure

The docs put integration tests against real external artifacts (databases,
file systems, network) to prove interactions, and ASP.NET Core's test host
handles HTTP requests in-process.

Use Testcontainers (`dotnet-testing`) to start the same engine you run in
production:

- Repository tests: real provider (PostgreSQL, SQL Server, SQLite only if you
  really use it), real migrations, real SQL.
- API tests: `WebApplicationFactory` + a container database; assert status,
  payload and persisted side effects.
- Messaging: containerized broker, publish and assert the consumer effect, or
  use a fake bus for pure handler tests.
- Run migrations once per fixture, isolate tests (transaction rollback, unique
  schema/database per fixture) and never share mutable state across tests in
  parallel.

What integration tests catch that unit tests cannot: mapping errors,
constraints, transaction behavior, serialization, DI registration mistakes,
middleware order, auth wiring.

## Contract tests

When services talk over HTTP or messages, test the contract, not the
implementation:

- Consumer-driven contracts: the consumer declares what it needs; the provider
  verifies it still satisfies them.
- Message contracts: assert the event schema and required fields; version
  events and tolerate additive changes.
- Since integration events are not shared libraries across services, a contract
  test is the safety net that replaces a shared type.
- Keep contracts in CI on both sides; a breaking change must fail the
  producer's build, not production.

## End-to-end tests

- Few, happy-path plus one critical failure path; they are slow and flaky.
- Start the real system (compose/orchestrator) and test through the public edge.
- Assert business outcomes, not internal state.
- Run them on a schedule or pre-release, not on every unit test run.
- Keep test data isolated and reset between runs.

## In-memory vs real infrastructure

| Choice | Good for | Danger |
| --- | --- | --- |
| EF Core InMemory | Quick handler/domain plumbing | Not a relational database: no SQL, constraints, transactions |
| SQLite in-memory | Fast relational-ish tests | Different SQL dialect and behavior from SQL Server/PostgreSQL |
| Mocks/fakes | Behavior at application boundaries | Over-mocked tests pass while the real wiring is broken |
| Testcontainers | Persistence, API, messaging integration | Slower; needs Docker in CI |

Rule: use fakes for *behavior*, the real engine for *persistence*. If a test
passes with InMemory but fails in production, it was never testing the database.

## Test the architecture itself

Cheap tests that keep the structure honest:

- A domain project must not reference infrastructure packages (assert via
  project references/assembly dependencies).
- Modules must not reference each other's internals.
- No handler may call `DbContext` directly if the rule says repositories.
- Public API surface of a bounded context is explicit.

These are ordinary unit tests over `Assembly.GetReferencedAssemblies()` or
project metadata, and they fail fast when someone breaks the boundary.

## Determinism and flakiness

- Inject `TimeProvider`, IDs and random sources; never use `DateTime.UtcNow`
  inside domain code under test.
- Await everything; no sleeps for synchronization.
- Isolate test data per test/fixture; no ordering assumptions.
- A flaky test is a bug in the test or a real race: quarantining it hides both.

## CI split

| Stage | Tests | Gate |
| --- | --- | --- |
| Fast | Domain + application with fakes | Every push |
| Integration | Containers for DB/broker | Every PR (or label) |
| Contract | Both sides | Every PR touching contracts |
| E2E | Deployed environment | Nightly / pre-release |

## Checklist

1. Is each business invariant covered by a domain test that also asserts the
   raised event?
2. Do handler tests use fakes and assert orchestration, not EF behavior?
3. Is every repository and API route exercised against the real provider at
   least once?
4. Are event and HTTP contracts verified on both producer and consumer sides?
5. Is there a small E2E suite for critical flows, not a second integration
   suite?
6. Are architecture rules enforced by tests?
7. Are tests deterministic (time, IDs, data isolation)?

## Sources

- Microsoft Learn: [Common web application architectures](https://learn.microsoft.com/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures)
- Microsoft Learn: [Testing ASP.NET Core services and web apps](https://learn.microsoft.com/dotnet/architecture/microservices/multi-container-microservice-net-applications/test-aspnet-core-services-web-apps)
