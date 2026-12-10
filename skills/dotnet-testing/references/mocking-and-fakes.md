---
title: Mocking and fakes
skill: dotnet-testing
tech:
  - xunit
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/testing/unit-testing-best-practices
  - https://learn.microsoft.com/dotnet/core/testing
  - https://learn.microsoft.com/dotnet/standard/datetime/timeprovider-overview
  - https://learn.microsoft.com/dotnet/core/extensions/timeprovider-testing
  - https://learn.microsoft.com/dotnet/core/extensions/httpclient-factory
license: CC-BY-4.0
---

# Mocking and fakes

> Distilled from the official documentation with attribution (CC BY 4.0).

## Fakes vs mocks vs stubs

The .NET docs use the terms loosely and testing literature uses them more
strictly; what matters is that the name matches the role:

| Role | What it does | Participates in `Assert`? |
| --- | --- | --- |
| Stub | returns canned answers so the code under test can run | no |
| Fake | a working, simplified implementation (in-memory repo, fake clock) | usually no |
| Mock | a double that decides pass/fail when you assert against it | yes |

- A stub is a controllable replacement for a collaborator; a mock is a fake
  that enters an assertion; "fake" is the generic term.
- The distinction is the assertion, not the class: `FakeOrder` is a stub when
  you only pass it to a constructor and a mock when you assert
  `mockOrder.Validated`.
- Misnaming a stub as a mock misleads readers. Name doubles by role:
  `StubClock`, `InMemoryOrderRepository`.

## Choosing NSubstitute or Moq (one per repo)

Both are third-party libraries; the official docs only define what a test
double does (return values and verify interactions), so the choice is a team
convention:

- Pick one per repository and keep it. Mixing `Substitute.For<T>()` and
  `new Mock<T>()` in the same suite doubles the vocabulary for no benefit.
- NSubstitute reads like a sentence (`sub.Received().Send(...)`); Moq is
  explicit about arrange/assert (`mock.Setup(...)`, `mock.Verify(...)`).
- Choose the one that makes the behavior assertion shortest in *your* code,
  not the one with more features.
- Hide complex setup behind a helper or a hand-written fake instead of
  spreading library-specific quirks through the tests.

For the production-time abstractions you are doubling, load the owning skill
(`dotnet-core`, `dotnet-efcore`, ...).

## Hand-written fakes

A hand-written fake implements the interface with real, simple behavior:

```csharp
public sealed class InMemoryOrderRepository : IOrderRepository
{
    private readonly Dictionary<Guid, Order> _orders = [];

    public Task<Order?> FindAsync(Guid id, CancellationToken ct) =>
        Task.FromResult(_orders.GetValueOrDefault(id));

    public Task SaveAsync(Order order, CancellationToken ct)
    {
        _orders[order.Id] = order;
        return Task.CompletedTask;
    }
}
```

Prefer them for small interfaces, stateful collaborators (repositories,
queues, clocks) and behavior you need in many tests. Costs: they must be
maintained when the interface grows, and they can accidentally reimplement
production logic.

Rule of thumb: fake the things you own that are cheap to fake; mock only the
boundary where the interaction is the contract.

## TimeProvider and FakeTimeProvider

`DateTime.Now`/`UtcNow` are static: there is no seam, so time-dependent tests
either pass on one day or assert nothing. Inject `TimeProvider` instead (in the
framework since .NET 8, `Microsoft.Bcl.TimeProvider` for older targets) and use
`TimeProvider.System` in production.

`FakeTimeProvider` comes from the `Microsoft.Extensions.TimeProvider.Testing`
package:

```csharp
[Fact]
public void Cache_entry_expires_after_timeout()
{
    var time = new FakeTimeProvider(
        new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));
    var cache = new CacheService(time);

    cache.Set("key", "value", TimeSpan.FromMinutes(10));
    time.Advance(TimeSpan.FromMinutes(11));

    Assert.False(cache.TryGet("key", out _));
}
```

- The default start is January 1, 2000, midnight UTC; you can also set the
  time, configure `AutoAdvanceAmount`, or set the local time zone.
- Advance time explicitly: `Advance` also fires timers created from the
  provider.
- Time-aware APIs accept the provider directly: `Task.Delay(TimeSpan,
  TimeProvider)`, `PeriodicTimer(TimeSpan, TimeProvider)`,
  `CancellationTokenSource(TimeSpan, TimeProvider)`.
- Do not mix `TimeProvider.System` and `FakeTimeProvider` in one test; work in
  UTC and convert only for display; dispose timers.
- Scheduling with `PeriodicTimer` and `TimeProvider` in production code is
  covered in `dotnet-workers` (`references/scheduling-and-deployment.md`).

## HttpMessageHandler fakes vs HttpClientFactory

For unit tests of code that makes HTTP calls, the seam is
`HttpMessageHandler`: override `SendAsync` and return a canned response.

```csharp
public sealed class StubHttpHandler(Func<HttpRequestMessage, HttpResponseMessage> respond)
    : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request, CancellationToken cancellationToken) =>
        Task.FromResult(respond(request));
}

var client = new HttpClient(new StubHttpHandler(_ =>
    new HttpResponseMessage(HttpStatusCode.OK)
    {
        Content = JsonContent.Create(new Order(Guid.NewGuid(), OrderStatus.Shipped)),
    }));
```

- This is ideal for one client wrapper: no network, deterministic responses,
  and you can assert on the request.
- It is wrong when production code resolves a typed or named client from DI:
  `new HttpClient(fake)` skips the configured base address, default headers
  and delegating handlers (auth, retry, resilience). You would be testing a
  pipeline that does not exist.
- Instead, replace the primary handler in the test service collection:
  `services.AddHttpClient<OrdersClient>()
  .ConfigurePrimaryHttpMessageHandler(() => new StubHttpHandler(...))`, or
  `ConfigureHttpClientDefaults` to affect every client. `IHttpClientFactory`
  keeps owning handler lifetime and pooling; the fake replaces only the
  network at the bottom.
- For an end-to-end HTTP test with the real pipeline use `WebApplicationFactory`
  (see [testcontainers-integration.md](testcontainers-integration.md)); for the
  production factory guidance load `dotnet-core`
  (`references/dependency-injection.md`).

## Over-mocking anti-patterns

- **Mocking what you don't own.** Framework and third-party types
  (`HttpClient`, `DbContext`, `ILogger`, `ClaimsPrincipal`) change and their
  setups are brittle. Use the framework's test seam (`WebApplicationFactory`,
  `TimeProvider`, `HttpMessageHandler`, the real database provider) or wrap the
  dependency in an interface you own.
- **Mocking the system under test or its value objects.**
  `new Mock<OrderService>()` tests a fake, not the service.
- **Deep mock chains.** `mock.GetA().GetB().GetC()` is a design smell: too many
  collaborators or a Law of Demeter violation.
- **Mocks that cannot fail.** A `Setup` nobody asserts, or a `Verify` that
  always passes, adds noise instead of coverage.
- **Asserting the recipe.** Verifying every internal call makes refactors fail
  even when behavior is unchanged.
- **Mocking everything in an integration test.** If the point is that
  components work together, use the real ones and fake only external
  boundaries.

Mocks are for boundaries you do not control or cannot run in tests; everything
else can be a real object or a fake.

## Assert behavior, not calls

Assert the observable result first: return value, state change, persisted row,
message published. Verify interactions only when the interaction *is* the
behavior.

```csharp
// Brittle: asserts the steps, not the result
repo.Received(1).FindAsync(id, Arg.Any<CancellationToken>());
repo.Received(1).SaveAsync(Arg.Any<Order>(), Arg.Any<CancellationToken>());

// Behavior: the order was persisted with the new status
var saved = await fakeRepo.FindAsync(id, CancellationToken.None);
Assert.Equal(OrderStatus.Shipped, saved!.Status);
```

- One logical outcome per test, one Act step: split multi-step tests instead
  of asserting several interactions in a row.
- When you do verify, verify the contract: "the payment was charged exactly
  once", "no email is sent when validation fails".
- If a test needs ten mocks to reach the assertion, the production type is too
  big: split it instead of growing the setup.

Related: [xunit.md](xunit.md) for assertions and fixtures,
[testcontainers-integration.md](testcontainers-integration.md) for real
dependencies, `dotnet-security`
(`references/authentication-authorization.md`) for auth types you should not
hand-mock, and `dotnet-perf` for measuring a slow suite.

## Sources

- Microsoft Learn: [Best practices for writing unit tests](https://learn.microsoft.com/dotnet/core/testing/unit-testing-best-practices),
  [Testing in .NET](https://learn.microsoft.com/dotnet/core/testing),
  [What is the TimeProvider class](https://learn.microsoft.com/dotnet/standard/datetime/timeprovider-overview),
  [Testing with FakeTimeProvider](https://learn.microsoft.com/dotnet/core/extensions/timeprovider-testing),
  [Use the IHttpClientFactory](https://learn.microsoft.com/dotnet/core/extensions/httpclient-factory).
