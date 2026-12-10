---
title: Testcontainers for integration tests
skill: dotnet-testing
tech:
  - xunit
  - testcontainers
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://dotnet.testcontainers.org/
  - https://dotnet.testcontainers.org/api/best_practices/
  - https://dotnet.testcontainers.org/api/wait_strategies/
  - https://dotnet.testcontainers.org/test_frameworks/xunit_net/
  - https://dotnet.testcontainers.org/api/resource_reaper/
  - https://dotnet.testcontainers.org/api/resource_reuse/
  - https://dotnet.testcontainers.org/cicd/
  - https://learn.microsoft.com/dotnet/core/testing
  - https://learn.microsoft.com/aspnet/core/test/integration-tests
license: CC-BY-4.0
---

# Testcontainers for integration tests

> Distilled from the official documentation with attribution (CC BY 4.0).

Testcontainers for .NET runs throwaway Docker containers from your tests. It
needs a Docker-API compatible container runtime; a local Docker installation is
not mandatory if a remote one is configured.

## Why real dependencies

A unit test exercises one component with fabricated collaborators (fakes,
stubs, mocks). An integration test exercises two or more components together
and often includes infrastructure: database, file system, network,
request-response pipeline (see [Testing in .NET](https://learn.microsoft.com/dotnet/core/testing)).

- Integration tests use the real components, need more code and data, and run
  slower. Limit them to the important infrastructure scenarios; if a behavior
  can be tested with a unit test, choose the unit test.
- In-memory providers are not the real engine. The ASP.NET Core docs recommend
  the SQLite provider as the in-memory choice when a real database is not an
  option, and describe the EF Core in-memory provider as limited to basic
  testing. SQL dialect, constraints, transactions and provider-specific
  behavior only show up against the real engine.
- A container gives you the real engine with a disposable lifecycle: every run
  starts from a known empty state.

For DbContext and provider strategy load `dotnet-efcore`; for raw ADO.NET or
Dapper connections load `dotnet-data`; for test project layout see
[xunit.md](xunit.md).

## Container builders and wait strategies

Modules wrap common images (`PostgreSqlBuilder`, `MsSqlBuilder`,
`RedisBuilder`, ...); `ContainerBuilder` is the generic fallback.

```csharp
var nginx = new ContainerBuilder("nginx:1.26.3-alpine3.20")
    .WithPortBinding(80, true) // random host port
    .WithWaitStrategy(Wait.ForUnixContainer()
        .UntilHttpRequestIsSucceeded(request => request.ForPath("/")))
    .Build();

await nginx.StartAsync();

using var http = new HttpClient
{
    BaseAddress = new UriBuilder("http", nginx.Hostname, nginx.GetMappedPublicPort(80)).Uri,
};
```

- **Pin the image tag.** Do not rely on `latest`: the best practices ask you to
  pin the image version, and the xUnit guide repeats that an unpinned tag
  causes flakiness.
- **Never assume startup is instant.** By default Testcontainers only waits
  until the container is running, which is not enough for most images. Add a
  wait strategy for readiness.
- Bind random host ports (`WithPortBinding(port, true)`) and read them with
  `GetMappedPublicPort(port)`; connect through `container.Hostname`, not
  `localhost`.
- Builders are immutable: reassign the result of every `With...` call.

| Wait strategy | Use when |
| --- | --- |
| `UntilHttpRequestIsSucceeded` | the service exposes an HTTP health or index endpoint |
| `UntilInternalTcpPortIsAvailable` | the process listens on a port inside the container |
| `UntilExternalTcpPortIsAvailable` | only the port mapping from the host matters |
| `UntilMessageIsLogged` | the app logs a ready message |
| `UntilContainerIsHealthy` | the image defines a Docker `HEALTHCHECK` |

An open TCP port does not mean the service is ready to handle requests; log,
health and HTTP checks are more reliable. Set per-strategy limits with
`o.WithTimeout(...)`; global defaults (infinite retries, 1 s interval, 1 h
timeout) are configurable through `TESTCONTAINERS_WAIT_STRATEGY_*` environment
variables. For containers that are expected to exit (migrations, setup
scripts) use `WaitStrategyMode.OneShot` instead of treating a normal exit as an
error.

## Fixtures (IAsyncLifetime, collection fixture)

Start the container once per scope, not once per test. `IAsyncLifetime` gives
async init/dispose; `IClassFixture<T>` shares the fixture inside one class and
`ICollectionFixture<DatabaseFixture>` shares it across every class of a collection.

```csharp
public sealed class DatabaseFixture : IAsyncLifetime
{
    public PostgreSqlContainer Container { get; } =
        new PostgreSqlBuilder("postgres:15.1").Build();

    public string ConnectionString => Container.GetConnectionString();

    public Task InitializeAsync() => Container.StartAsync();

    public Task DisposeAsync() => Container.DisposeAsync().AsTask();
}

[CollectionDefinition("database")]
public sealed class DatabaseCollection : ICollectionFixture<DatabaseFixture> { }

[Collection("database")]
public sealed class OrderRepositoryTests(DatabaseFixture db)
{
    [Fact]
    public async Task Persists_order() { /* use db.ConnectionString */ }
}
```

- Dispose via the fixture: xUnit disposes it after the last test of the
  class/collection, so the container is stopped and removed exactly once.
- The `IAsyncLifetime` signature depends on the xUnit major (`Task` in v2,
  `ValueTask` in v3); see [xunit.md](xunit.md).
- `ICollectionFixture<DatabaseFixture>` shares a container across classes; use
  `IClassFixture<T>` when only one class needs it.
- `Testcontainers.Xunit` (v2) and `Testcontainers.XunitV3` (v3) ship
  `ContainerTest<...>`, `ContainerFixture<...>`, `DbContainerTest` and
  `DbContainerFixture` base classes if you do not want to write the lifetime
  yourself.

## Reuse and resource cleanup (Ryuk)

Every Docker resource gets a Resource Reaper session id. When the run ends -
successfully or not - Moby Ryuk removes the leftovers. Keep it enabled: it is
what cleans up after a crashed test process. Disable it
(`TESTCONTAINERS_RYUK_DISABLED=true`) only where something else cleans up, such
as ephemeral CI nodes; Bitbucket Pipelines, for example, does not support Ryuk.

- `WithReuse(true)` keeps a container between runs (experimental). Reuse
  disables the Resource Reaper for that resource, matches by a hash of the
  builder configuration and can collide: add a distinct label or pass a custom
  hash.
- Reuse is not a replacement for a shared fixture: prefer one instance per
  class/collection over cross-run reuse.
- Disposing a reusable container stops it; the next run restarts it, possibly
  on a different random host port.

Avoid static container names and static host ports, do not mount host paths
(use `WithResourceMapping`), and do not disable Ryuk just to make CI pass.

## WebApplicationFactory + container connection string

`WebApplicationFactory<Program>` boots the app with `TestServer` (see
`dotnet-aspnetcore`, `references/minimal-apis.md`). Point the app at the
container by replacing the registration in the test host: the test callback
runs after `Program.cs`, so the app's own registration already exists.

```csharp
public sealed class ApiFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _db =
        new PostgreSqlBuilder("postgres:15.1").Build();
    private WebApplicationFactory<Program> _factory = null!;

    public HttpClient Client { get; private set; } = null!;

    public async Task InitializeAsync()
    {
        await _db.StartAsync();
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services =>
            {
                var descriptor = services.SingleOrDefault(
                    d => d.ServiceType == typeof(IDbContextOptionsConfiguration<AppDbContext>));
                if (descriptor is not null) services.Remove(descriptor);

                services.AddDbContext<AppDbContext>(options =>
                    options.UseNpgsql(_db.GetConnectionString()));
            }));
        Client = _factory.CreateClient();
    }

    public async Task DisposeAsync()
    {
        Client.Dispose();
        await _factory.DisposeAsync();
        await _db.DisposeAsync();
    }
}
```

- Keep unit and integration tests in separate projects, and give integration
  tests their own database.
- The `Program` entry point must be reachable from the test project; add
  `public partial class Program { }` if needed.
- Authentication in the test host (test authentication handler, claims,
  policies) belongs to `dotnet-security`
  (`references/authentication-authorization.md`); testing a worker or hosted
  service belongs to `dotnet-workers`.

## Parallelism and unique databases

xUnit runs collections in parallel (a class is its own collection by default),
so two collections can touch containers at the same time; see
[xunit.md](xunit.md).

- One container per collection is the simplest isolation: each collection
  fixture instance gets its own server and database.
- If you deliberately share one server across parallel collections (assembly
  fixture, reused container, CI service container), use a **unique database
  (or schema) per collection**, created in `InitializeAsync` and dropped with
  the collection.
- Never share one mutable database across parallel collections: they will see
  each other's rows and fail randomly.

```csharp
public sealed class PostgresFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container =
        new PostgreSqlBuilder("postgres:15.1").Build();

    public string ConnectionString { get; private set; } = "";

    public async Task InitializeAsync()
    {
        await _container.StartAsync();
        // Unique per fixture instance, so parallel collections never share rows.
        ConnectionString = WithDatabase(
            _container.GetConnectionString(), $"tests_{Guid.NewGuid():N}");
    }

    public async Task DisposeAsync() => await _container.DisposeAsync();

    private static string WithDatabase(string connectionString, string database) =>
        new NpgsqlConnectionStringBuilder(connectionString) { Database = database }
            .ConnectionString;
}
```

Containers are expensive: each running one costs memory, so cap parallel
collections (`maxParallelThreads` in `xunit.runner.json`) instead of starting
ten databases. Measure the suite before tuning it (`dotnet-perf`).

## CI without Docker

Testcontainers needs a Docker-API compatible runtime, so a job without Docker
cannot run these tests:

- Keep them in a separate project or trait (`[Trait("Category", "Integration")]`)
  and exclude them from the unit job:
  `dotnet test --filter Category!=Integration`.
- If you gate them by environment, skip explicitly instead of failing: check an
  environment variable (`RUN_INTEGRATION_TESTS`) and return early, or mark the
  test skipped. A container that cannot start is an error, not a silent pass.
- CI with Docker: hosted agents usually ship Docker; GitLab needs a
  Docker-in-Docker service and `DOCKER_HOST=tcp://docker:2375`. A remote daemon
  is configured through `DOCKER_HOST` as well.
- Adjust Ryuk only in restricted environments where something else cleans up
  (see above).
- Do not run several integration jobs in parallel on one host if containers
  exhaust its memory.

The suite should stay green without Docker: unit tests run, integration tests
skip.

## Sources

- Testcontainers for .NET: [Welcome](https://dotnet.testcontainers.org/),
  [Best practices](https://dotnet.testcontainers.org/api/best_practices/),
  [Wait strategies](https://dotnet.testcontainers.org/api/wait_strategies/),
  [Testing with xUnit.net](https://dotnet.testcontainers.org/test_frameworks/xunit_net/),
  [Resource Reaper](https://dotnet.testcontainers.org/api/resource_reaper/),
  [Reusing resources](https://dotnet.testcontainers.org/api/resource_reuse/),
  [Continuous integration](https://dotnet.testcontainers.org/cicd/).
- Microsoft Learn: [Testing in .NET](https://learn.microsoft.com/dotnet/core/testing),
  [Integration tests in ASP.NET Core](https://learn.microsoft.com/aspnet/core/test/integration-tests).
