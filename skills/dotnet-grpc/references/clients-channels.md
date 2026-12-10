---
title: gRPC clients, channels and resilience
skill: dotnet-grpc
tech:
  - grpc
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/grpc/client
  - https://learn.microsoft.com/aspnet/core/grpc/clientfactory
  - https://learn.microsoft.com/aspnet/core/grpc/deadlines-cancellation
  - https://learn.microsoft.com/aspnet/core/grpc/retries
  - https://learn.microsoft.com/aspnet/core/grpc/authn-and-authz
  - https://learn.microsoft.com/aspnet/core/grpc/configuration
  - https://learn.microsoft.com/aspnet/core/grpc/performance
license: CC-BY-4.0
---

# Clients, channels and resilience

> Distilled from the official documentation with attribution (CC BY 4.0).

## Grpc.Net.Client basics

```csharp
var channel = GrpcChannel.ForAddress("https://localhost:5001");
var client = new Greet.GreeterClient(channel);
var reply = await client.SayHelloAsync(new HelloRequest { Name = "World" });
```

- A channel is the long-lived connection object; a client is a lightweight
  wrapper created from it.
- Channel facts: creating one is expensive; it reconnects automatically after
  a lost connection; it is thread-safe and multiplexes concurrent calls over
  one HTTP/2 connection.
- Clients: cheap, do not cache them, create as many as you need from the same
  channel, including different client types.
- TLS follows the address scheme: `https` negotiates TLS, `http` is insecure.
  Channel and service security must match or the call fails.
- `GrpcChannelOptions` configures `HttpHandler`, `HttpClient`,
  `MaxSendMessageSize` / `MaxReceiveMessageSize` (receive default 4 MB),
  `LoggerFactory`, `Credentials`, `ServiceConfig` (retries), `MaxRetryAttempts`
  (default 5), `MaxRetryBufferSize` (16 MB) and
  `MaxRetryBufferPerCallSize` (1 MB).

## Channel reuse: the first rule

Reusing a channel multiplexes calls over an existing HTTP/2 connection.
Creating one per call adds a socket open, TCP handshake, TLS negotiation and
HTTP/2 setup before the request. In .NET the internal handler also creates
extra HTTP/2 connections when the concurrent stream limit is reached
(`SocketsHttpHandler.EnableMultipleHttp2Connections`, on by default for
`GrpcChannel`), so a high-load app does not need a channel pool.
For long-running or high-load streaming, a queued call waits for a free stream:
watch `Kestrel`'s stream limits before raising them.

## DI with the gRPC client factory

```csharp
builder.Services.AddGrpcClient<Greeter.GreeterClient>(o =>
{
    o.Address = new Uri("https://localhost:5001");
});
```

- Package: `Grpc.Net.ClientFactory`. Clients are registered as transient and
  injected into controllers, hubs, services or any DI type.
- `HttpClientFactory` manages the underlying `HttpMessageHandler` lifetime:
  the centralized, recommended option inside ASP.NET Core apps.
- `ConfigurePrimaryHttpMessageHandler` customizes the handler (certificates,
  proxies, keep-alive pings).
- `ConfigureChannel` receives `GrpcChannelOptions`.
- `AddInterceptor<T>()` adds a client interceptor; by default it is created
  once and shared, use `InterceptorScope.Client` when it needs scoped services.
- Named clients: `AddGrpcClient<T>("Name", ...)` and
  `GrpcClientFactory.CreateClient<T>("Name")` when one type needs several
  configurations (with and without auth).

## Deadlines

```csharp
try
{
    var response = await client.SayHelloAsync(
        new HelloRequest { Name = "World" },
        deadline: DateTime.UtcNow.AddSeconds(5));
}
catch (RpcException ex) when (ex.StatusCode == StatusCode.DeadlineExceeded)
{
    // timeout
}
```

- There is **no default deadline**: without one, a call can run forever.
- The deadline is an absolute UTC time, sent to the server and tracked
  independently by both sides.
- Client: aborts the HTTP request and throws `DeadlineExceeded`.
- Server: `ServerCallContext.CancellationToken` is raised; the method keeps
  running unless the token is honored. Pass it to database queries, HTTP
  calls and every async operation.
- Propagation: use `context.Deadline` on child calls, or
  `EnableCallContextPropagation()` (package
  `Grpc.AspNetCore.Server.ClientFactory`) to propagate deadline and token
  automatically. With several deadlines the smallest wins.
- With retries configured, the deadline covers all attempts and stops them.

## Cancellation

- Pass `CallOptions.CancellationToken` or dispose the call to cancel.
- On the server, honor `context.CancellationToken` and propagate it to child
  calls so canceled work frees resources quickly.
- Streaming: keep the call object, `Dispose()` it when the consumer goes away
  (for example the user leaves the page).

## Retries (transient fault handling)

```csharp
var methodConfig = new MethodConfig
{
    Names = { MethodName.Default },
    RetryPolicy = new RetryPolicy
    {
        MaxAttempts = 5,
        InitialBackoff = TimeSpan.FromSeconds(1),
        MaxBackoff = TimeSpan.FromSeconds(5),
        BackoffMultiplier = 1.5,
        RetryableStatusCodes = { StatusCode.Unavailable }
    }
};

var channel = GrpcChannel.ForAddress("https://localhost:5001", new GrpcChannelOptions
{
    ServiceConfig = new ServiceConfig { MethodConfigs = { methodConfig } }
});
```

- The policy is configured once per channel in the service config; `Names`
  selects methods (`MethodName.Default` = all).
- Options: `MaxAttempts` (including the first attempt, capped by
  `MaxRetryAttempts`), `InitialBackoff`, `MaxBackoff`, `BackoffMultiplier`,
  `RetryableStatusCodes`. The actual delay is randomized between 0 and the
  current backoff.
- A call is retried only while it is uncommitted, the status is retryable,
  attempts remain and the deadline is not exceeded. A call commits when the
  client receives response headers or when sent messages exceed the retry
  buffer.
- Server streaming and bidirectional calls do not retry after the first
  response message; client-streaming buffered messages are bounded.
- Retried calls carry `grpc-previous-rpc-attempts` metadata (1 for the first
  retry) that the server can inspect for idempotency decisions.
- Hedging (`HedgingPolicy`) sends several copies in parallel and takes the
  first success; only for methods safe to execute multiple times. It cannot
  be combined with a retry policy.

## Authentication headers

- Metadata = HTTP headers. Simple approach:

```csharp
var headers = new Metadata { { "Authorization", $"Bearer {token}" } };
var response = await client.BuyTicketsAsync(request, headers);
```

- `CallCredentials` centralizes it on the channel:

```csharp
var credentials = CallCredentials.FromInterceptor(async (context, metadata) =>
{
    var token = await tokenProvider.GetTokenAsync(context.CancellationToken);
    metadata.Add("Authorization", $"Bearer {token}");
});

var channel = GrpcChannel.ForAddress(address, new GrpcChannelOptions
{
    Credentials = ChannelCredentials.Create(new SslCredentials(), credentials)
});
```

- `CallCredentials` are only sent on TLS channels. For insecure channels the
  app must opt in with `UnsafeUseInsecureChannelCallCredentials`, which is not
  recommended for production.
- Client factory: `AddCallCredentials((context, metadata) => ...)`; an
  overload receives `IServiceProvider` for scoped/transient services
  (available since `Grpc.Net.ClientFactory` 2.46.0).
- Client certificates: add the X.509 certificate to `HttpClientHandler`
  (`handler.ClientCertificates.Add(cert)`) and pass it as
  `GrpcChannelOptions.HttpHandler`.

## Async rules

- Always `await`: never `Task.Result` or `.Wait()` on a gRPC call. Blocking
  starves the thread pool and can deadlock.
- Unary methods generate both `SayHelloAsync` and a blocking `SayHello`; the
  blocking one is forbidden in async code (always in Blazor WebAssembly).
