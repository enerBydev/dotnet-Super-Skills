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
last_verified: "2026-12-10"
sources:
  - https://xunit.net/docs/
license: CC-BY-4.0
---

# xUnit

## v2 vs v3

xUnit v3 is the current major line; v2 is in maintenance mode (critical fixes
only). `[Fact]`, `[Theory]`, `[InlineData]`, `IClassFixture<T>`,
`ICollectionFixture<T>` and the core `Assert` API are the same in both majors.
What changes is packaging, the runner model and a few interfaces:

| Concern | v2 | v3 |
| --- | --- | --- |
| Core package | `xunit` | `xunit.v3` (or `xunit.v3.mtp-v1` / `-mtp-v2` / `-mtp-off` to choose Microsoft Testing Platform support) |
| VSTest adapter | `xunit.runner.visualstudio` | `xunit.runner.visualstudio` 3.0.0+ |
| VSTest driver | `Microsoft.NET.Test.Sdk` | `Microsoft.NET.Test.Sdk` (only when using VSTest) |
| Project | class library | `<OutputType>Exe</OutputType>`: standalone executable run with `dotnet run` |
| Abstractions | `xunit.abstractions` | removed |
| Runner | external (VSTest, console runner) | in-process runner inside the test project; `xunit.v3.runner.console` only to run several assemblies |
| Templates | `dotnet new xunit` | `dotnet new install xunit.v3.templates` then `dotnet new xunit3` |

v3 requires .NET Framework 4.7.2+ or .NET 8+. It also supports Microsoft
Testing Platform natively: `<UseMicrosoftTestingPlatformRunner>true</UseMicrosoftTestingPlatformRunner>`
switches the command line, and `dotnet test` uses MTP via
`TestingPlatformDotnetTestSupport` (SDK 8/9) or `global.json`
`"test": { "runner": "Microsoft.Testing.Platform" }` (SDK 10+). Without MTP,
`dotnet test` goes through VSTest. Coverage: `coverlet.collector` (VSTest) or the
MTP code-coverage extension.

## Facts and theories

```csharp
[Fact]
public void Adds_item_to_cart() { }

[Theory]
[InlineData(2, 3, 5)]
[InlineData(9, 3, 3)]
public void Divides(int a, int b, int expected) => Assert.Equal(expected, a / b);
```

- `[Fact]`: no parameters, one case.
- `[Theory]`: data-driven; failing cases are reported individually.
- Use records and `Assert.Equivalent` for object graphs.

`MemberData` sources differ between majors:

| Data row type | v2 | v3 |
| --- | --- | --- |
| `object[]` | yes | yes (legacy) |
| `TheoryData<...>` | yes | yes (legacy) |
| tuples / `ITuple` | no | yes |
| `ITheoryDataRow` / `TheoryDataRow<...>` | no | yes (preferred) |
| async `MemberData` | no | yes (`Task<>` / `ValueTask<>`) |

```csharp
// v2: rows are object[]
public static IEnumerable<object[]> DivisionCases => [[10, 2, 5], [9, 3, 3]];

// v3: typed rows, with per-row metadata (Skip, Explicit, Timeout, Traits...)
public static IEnumerable<TheoryDataRow<int, int, int>> DivisionCases =>
    [new(10, 2, 5), new(9, 3, 3)];
```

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
| `[assembly: AssemblyFixture(typeof(T))]` (v3) | whole assembly | setup shared by every class |

```csharp
// v3 signatures; in v2 the IAsyncLifetime members return Task (see below)
public sealed class DatabaseFixture : IAsyncLifetime
{
    public PostgreSqlContainer Container { get; } = new PostgreSqlBuilder().Build();
    public async ValueTask InitializeAsync() => await Container.StartAsync();
    public async ValueTask DisposeAsync() => await Container.StopAsync();
}

[CollectionDefinition("db")]
public sealed class DbCollection : ICollectionFixture<DatabaseFixture> { }

[Collection("db")]
public sealed class OrderRepositoryTests(DatabaseFixture db) { }
```

Fixtures are for read-only infrastructure. Mutable state belongs to each test or
to a factory that creates a fresh instance.

### IAsyncLifetime

| Member | v2 | v3 |
| --- | --- | --- |
| `InitializeAsync` | `Task` | `ValueTask` |
| `DisposeAsync` | own member, `Task` | inherited from `IAsyncDisposable`, `ValueTask` |
| Cleanup | calls `DisposeAsync` and `Dispose` when both exist | calls only `DisposeAsync` |
| `IAsyncDisposable` alone | not supported | supported |

```csharp
// v2
public sealed class DbFixture : IAsyncLifetime
{
    public Task InitializeAsync() => Container.StartAsync();
    public Task DisposeAsync() => Container.StopAsync();
}

// v3
public sealed class DbFixture : IAsyncLifetime
{
    public async ValueTask InitializeAsync() => await Container.StartAsync();
    public async ValueTask DisposeAsync() => await Container.StopAsync();
}
```

The compiler tells you when a snippet from the other major is pasted in.

## Output from tests (ITestOutputHelper)

```csharp
public sealed class OrderTests(ITestOutputHelper output)
{
    [Fact]
    public void Logs_details()
    {
        output.WriteLine("created order 42");
        Assert.True(true);
    }
}
```

| | v2 | v3 |
| --- | --- | --- |
| Namespace | `Xunit.Abstractions` | `Xunit` |
| Package | `xunit.abstractions` | ships with the v3 core package |
| API | `WriteLine` | `Write` and `WriteLine` |

## Skipping tests

Static skip is unchanged: `[Fact(Skip = "reason")]`. v3 adds runtime skip,
`[Fact(Explicit = true)]` (only runs on request) and `SkipUnless` / `SkipWhen`
properties that name a public static `bool` property:

```csharp
[Fact]
public void Imports_legacy_file()
{
    Assert.SkipUnless(File.Exists("legacy.csv"), "legacy.csv not present");
    Assert.SkipWhen(OperatingSystem.IsWindows(), "legacy import is POSIX only");
    // Assert.Skip("reason") skips unconditionally.
}
```

## Parallelization

- By default each test class is its own collection, and collections run in
  parallel. Tests inside a class run sequentially. Same in v2 and v3.
- `[Collection("name")]` groups classes that must not run in parallel;
  `[CollectionDefinition("name", DisableParallelization = true)]` opts a
  collection out entirely.
- v3 (4.0+) adds parallel mode `all` (every test in parallel) and
  `[Collection<T>]` for a collection definition type directly (.NET 8+).
- The algorithm is `Conservative` by default since v2 2.8:
  `[assembly: CollectionBehavior(ParallelAlgorithm = ParallelAlgorithm.Aggressive)]`
  in v2 and v3 prior to 4.0, `[assembly: Parallelization(Algorithm = ...)]` in
  v3 4.0+.
- Configure with `xunit.runner.json` (`parallelizeTestCollections`,
  `maxParallelThreads`, `parallelizeAssembly`, `parallelAlgorithm`) copied to
  the output directory.
- Parallel tests touching a shared database must use unique schemas/databases.

## Running

```bash
dotnet test                                              # v2, or v3 via VSTest/MTP
dotnet run                                               # v3 executable directly
dotnet test --filter FullyQualifiedName~OrderService      # VSTest filters
dotnet test --filter Category=Integration
```

`[Trait("Category", "Integration")]` enables the filter above. With MTP mode
the filter switches differ (`dotnet test -- --filter-class OrderService` on
SDK 8/9, `dotnet test --filter-class OrderService` on SDK 10+).

## Flaky suites

Usual causes: shared static state, `DateTime.Now`/`Random`/Guid without
abstraction (inject `TimeProvider`), fixed ports, database leftovers, and tests
that depend on each other's order. Fix the cause - retries hide bugs.

## Sources

- xUnit.net documentation: https://xunit.net/docs/
