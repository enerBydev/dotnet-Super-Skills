---
title: xUnit in practice
skill: dotnet-testing
tech:
  - xunit
versions:
  - "8.0"
  - "9.0"
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://xunit.net/docs/
license: CC-BY-4.0
---

# xUnit

## v2 vs v3

xUnit v3 is the current major line; v2 remains maintained. The package names,
runner model and some interfaces differ (for example async lifetime signatures
changed). Always check the `.csproj` and NuGet before writing attributes:

- v2: `xunit` + `xunit.runner.visualstudio` + `Microsoft.NET.Test.Sdk`.
- v3: `xunit.v3` + a runner (Microsoft.Testing.Platform and/or VSTest) +
  `Microsoft.NET.Test.Sdk` when using VSTest.
- Coverage: `coverlet.collector`.

`dotnet new xunit` scaffolds the current template.

## Facts and theories

```csharp
[Fact]
public void Adds_item_to_cart() { }

[Theory]
[InlineData(2, 3, 5)]
[MemberData(nameof(DivisionCases))]
public void Divides(int a, int b, int expected) => Assert.Equal(expected, a / b);

public static IEnumerable<object[]> DivisionCases => [[10, 2, 5], [9, 3, 3]];
```

- `[Fact]`: no parameters, one case.
- `[Theory]`: data-driven; failing cases are reported individually.
- Use records and `Assert.Equivalent` for object graphs.

## Assertions

- `Assert.Equal` is value equality (order-sensitive for collections).
- `Assert.Same` is reference identity.
- `Assert.Equivalent(expected, actual)` compares shape, ignoring extra members.
- `Assert.Throws<T>` / `Assert.ThrowsAsync<T>` return the exception for further checks.
- `Assert.All(collection, item => ...)`, `Assert.Contains`, `Assert.Matches`.

## Fixtures (shared setup)

| Mechanism | Scope | Use |
| --- | --- | --- |
| Constructor / `IDisposable` | one test instance | cheap per-test state |
| `IClassFixture<T>` | all tests in one class | expensive read-only setup per class |
| `ICollectionFixture<T>` + `[Collection]` | all classes in the collection | database/container shared across classes |
| `IAsyncLifetime` | per class/collection | async init/dispose |

```csharp
public sealed class DatabaseFixture : IAsyncLifetime
{
    public PostgreSqlContainer Container { get; } = new PostgreSqlBuilder().Build();
    public Task InitializeAsync() => Container.StartAsync();
    public Task DisposeAsync() => Container.StopAsync();
}

[CollectionDefinition("db")]
public sealed class DbCollection : ICollectionFixture<DatabaseFixture> { }

[Collection("db")]
public sealed class OrderRepositoryTests(DatabaseFixture db) { }
```

The `IAsyncLifetime` signatures depend on the major version:

- xUnit v2: `Task InitializeAsync()` and `Task DisposeAsync()`.
- xUnit v3: the interface returns `ValueTask` instead.

Match the interface of the version referenced in your `.csproj`; the compiler
will tell you if you copied a snippet from the other major.

Fixtures are for read-only infrastructure. Mutable state belongs to each test or
to a factory that creates a fresh instance.

## Parallelization

- By default each test class is its own collection, and collections run in
  parallel. Tests inside a class run sequentially.
- `[Collection("name")]` groups classes that must not run in parallel.
- Configure with `xunit.runner.json` (`parallelizeTestCollections`,
  `maxParallelThreads`, `parallelizeAssembly`) copied to the output directory.
- Parallel tests touching a shared database must use unique schemas/databases.

## Running

```bash
dotnet test
dotnet test --filter FullyQualifiedName~OrderService
dotnet test --filter Category=Integration
```

`[Trait("Category", "Integration")]` enables the filter above. Output from tests:
inject `ITestOutputHelper`.

## Flaky suites

Usual causes: shared static state, `DateTime.Now`/`Random`/Guid without
abstraction (inject `TimeProvider`), fixed ports, database leftovers, and tests
that depend on each other's order. Fix the cause - retries hide bugs.

## Sources

- xUnit.net documentation: https://xunit.net/docs/
