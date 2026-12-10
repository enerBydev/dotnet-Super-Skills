---
name: dotnet-testing
description: >
  Testing .NET code with xUnit: facts and theories, fixtures, collections,
  parallelization, assertions, async lifetime, integration tests and Testcontainers.
  Úsala para escribir tests, xunit, organizar fixtures, filtrar dotnet test,
  mocking y depurar suites lentas o flaky.
metadata:
  tech:
    - xunit
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Testing .NET (xUnit)

## When to use

- Creating or reorganizing test projects.
- Choosing between Fact/Theory, class fixtures and collection fixtures.
- Async tests, `IAsyncLifetime`, parallelism and flaky suites.
- Integration tests with databases/containers.

## Checklist

1. Which xUnit major? v3 is the current line; v2 is still maintained. Check the
   package versions in the `.csproj` before writing attributes.
2. Unit tests should be deterministic and isolated: no shared mutable state.
3. A fixture is for expensive *read-only* setup; state that mutates belongs in
   each test or in a factory.
4. Parallelism is per test collection: classes run in parallel by default.
5. For integration tests prefer a real dependency (Testcontainers) over mocks
   of the database.

## References

| File | Load when |
| --- | --- |
| [references/xunit.md](references/xunit.md) | Facts, theories, fixtures, collections, assertions, async, parallelization |
| [references/testcontainers-integration.md](references/testcontainers-integration.md) | Real dependencies: container builders, wait strategies, fixtures, Ryuk, `WebApplicationFactory`, parallel databases, CI without Docker |
| [references/mocking-and-fakes.md](references/mocking-and-fakes.md) | Fakes vs mocks vs stubs, NSubstitute or Moq, hand-written fakes, `TimeProvider`/`FakeTimeProvider`, `HttpMessageHandler` fakes, over-mocking |

## Golden rules

- A test that fails randomly is a bug in the test or in the concurrency
  contract - don't retry it away.
- Name tests by behavior, not by method name.
- Assert one logical outcome per test.
