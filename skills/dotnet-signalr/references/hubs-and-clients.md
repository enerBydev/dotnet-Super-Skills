---
title: SignalR hubs, clients and streaming
skill: dotnet-signalr
tech:
  - signalr
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/signalr/hubs
  - https://learn.microsoft.com/aspnet/core/signalr/hubcontext
  - https://learn.microsoft.com/aspnet/core/signalr/dotnet-client
  - https://learn.microsoft.com/aspnet/core/signalr/javascript-client
  - https://learn.microsoft.com/aspnet/core/signalr/streaming
  - https://learn.microsoft.com/aspnet/core/signalr/background-services
  - https://learn.microsoft.com/aspnet/core/signalr/configuration
license: CC-BY-4.0
---

# Hubs, clients and streaming

> Distilled from the official ASP.NET Core SignalR documentation with
> attribution (CC BY 4.0).

## Wire-up

```csharp
builder.Services.AddSignalR();
...
app.MapHub<ChatHub>("/chat");
```

The SignalR server assemblies ship with the .NET SDK shared framework. The
JavaScript client is the npm package `@microsoft/signalr`; the .NET client is
`Microsoft.AspNetCore.SignalR.Client`.

## Hub basics

A hub is a class that inherits from `Hub`; every `public` method becomes callable
from clients.

```csharp
public class ChatHub : Hub
{
    public async Task SendMessage(string user, string message)
        => await Clients.All.SendAsync("ReceiveMessage", user, message);
}
```

- Parameters, return values and complex objects are serialized by the hub
  protocol: JSON (default) or MessagePack.
- Each hub method call runs on a **new hub instance**. Don't store state in hub
  properties; use a singleton service or `Context.Items`.
- Rename the client-visible method with `[HubMethodName("Name")]`.
- Exceptions: unexpected exceptions reach the client as a generic error
  message. Throw `HubException` when the message is safe to expose. Never
  enable `EnableDetailedErrors` in production (it can leak sensitive data).
- From .NET 11, a hub method can declare a `CancellationToken`; the server
  supplies it and it is canceled when the client cancels the invocation or the
  connection closes. Cancellation is cooperative.

### Context

| Member | Meaning |
| --- | --- |
| `Context.ConnectionId` | Unique id of this connection |
| `Context.UserIdentifier` | SignalR user id (default: `ClaimTypes.NameIdentifier`) |
| `Context.User` | `ClaimsPrincipal` of the connection |
| `Context.Items` | Key/value store that survives across invocations of a connection |
| `Context.ConnectionAborted` | Token signaled when the connection aborts |
| `Context.GetHttpContext()` | `HttpContext` (headers, query string), or `null` |
| `Context.Abort()` | Aborts the connection |

## Sending to clients

| API | Target |
| --- | --- |
| `Clients.All` | Every connected client |
| `Clients.Caller` | The client that invoked the hub method |
| `Clients.Others` | All clients except the caller |
| `Clients.Client(id)` / `Clients.Clients(ids)` | Specific connection(s) |
| `Clients.AllExcept(ids)` | All except the listed connections |
| `Clients.Group(name)` / `Clients.Groups(names)` | Group members |
| `Clients.GroupExcept(name, ids)` / `Clients.OthersInGroup(name)` | Group with exclusions |
| `Clients.User(id)` / `Clients.Users(ids)` | All connections of a user |

`SendAsync("ClientMethod", args...)` is fire-and-forget from the server.
`Client(...)` and `Caller` also expose `InvokeAsync<TResult>` to request a result
from the client (strongly typed hubs can return the value directly):

```csharp
public async Task<string> WaitForMessage(string connectionId)
{
    using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
    return await Clients.Client(connectionId).InvokeAsync<string>("GetMessage", cts.Token);
}
```

## Strongly typed hubs

Wrap client methods in an interface to get compile-time checking:

```csharp
public interface IChatClient
{
    Task ReceiveMessage(string user, string message);
}

public class ChatHub : Hub<IChatClient>
{
    public Task SendMessage(string user, string message)
        => Clients.All.ReceiveMessage(user, message);
}
```

`Hub<T>` disables `SendAsync` and only exposes the interface methods. The
`Async` suffix is **not** stripped from method names: register the handler as
`MyMethodAsync` if the interface method ends that way.

## IHubContext: send from outside a hub

Inject `IHubContext<THub>` (or `IHubContext<THub, TClient>` for a strongly typed
hub) into controllers, middleware, background services or any DI service:

```csharp
public class Worker(IHubContext<ClockHub, IClock> clock) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            await clock.Clients.All.ShowTime(DateTime.Now);
            await Task.Delay(1000, stoppingToken);
        }
    }
}
```

`IHubContext` can only notify clients; it cannot call hub methods. There is no
caller, so `Caller`, `Others` and `ConnectionId` aren't available. Never resolve
a hub itself from DI.

## DI in hubs

Hub constructor and method injection are supported. Hub instances are created
per invocation with `ActivatorUtilities`:

- Singleton services injected into a hub outlive it.
- Scoped and transient services live as long as the hub invocation (the
  framework creates a DI scope per invocation).

Prefer `IDbContextFactory<TContext>` for database work in hubs; a shared scoped
`DbContext` is not thread-safe. Use `[FromServices]` on a method parameter to
force DI resolution, or set `HubOptions.DisableImplicitFromServicesParameters`
when a parameter could come from either DI or the client. Keyed services work
with `[FromKeyedServices("key")]`.

## Lifecycle

```csharp
public override async Task OnConnectedAsync()
{
    await Groups.AddToGroupAsync(Context.ConnectionId, "SignalR Users");
    await base.OnConnectedAsync();
}

public override async Task OnDisconnectedAsync(Exception? exception)
{
    // exception is null on an intentional disconnect (e.g. connection.stop()).
    await base.OnDisconnectedAsync(exception);
}
```

Group membership is removed automatically on disconnect; don't call
`RemoveFromGroupAsync` in `OnDisconnectedAsync`. In .NET 11+,
`OnAuthenticationRefreshedAsync` runs after a token refresh if the hub enables
authentication refresh.

## .NET client

```csharp
var connection = new HubConnectionBuilder()
    .WithUrl("https://example.com/chathub", options =>
    {
        options.AccessTokenProvider = () => Task.FromResult(token);
    })
    .WithAutomaticReconnect()
    .Build();

connection.On<string, string>("ReceiveMessage", (user, message) => { });

connection.Reconnecting += error => Task.CompletedTask;
connection.Reconnected += connectionId => Task.CompletedTask;
connection.Closed += error => Task.CompletedTask;

await connection.StartAsync();
await connection.InvokeAsync("SendMessage", "user", "hello");
```

- `InvokeAsync` waits for the server method and surfaces server exceptions;
  `SendAsync` only waits until the message is sent.
- `WithAutomaticReconnect()` retries after 0, 2, 10 and 30 seconds by default
  and stops after four attempts; it does **not** retry a failed initial start.
- After a reconnect the server sees a new `ConnectionId`, so groups must be
  rejoined.
- Register `On` handlers before `StartAsync` to avoid missing early messages.

## JavaScript client

```javascript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/chathub")
    .withAutomaticReconnect()
    .configureLogging(signalR.LogLevel.Information)
    .build();

connection.on("ReceiveMessage", (user, message) => { });
connection.onreconnecting(error => { });
connection.onreconnected(connectionId => { });
connection.onclose(error => { });

await connection.start();
await connection.invoke("SendMessage", user, message); // waits for the server
await connection.send("SendMessage", user, message);    // no server response
```

The default automatic reconnect waits 0, 2, 10 and 30 seconds; `onreconnected`
receives a new connection id (undefined when negotiation is skipped). Initial
`start()` failures must be retried manually. Calling hub methods from a client
requires Azure SignalR Service in *Default* mode.

## Streaming

A hub method is a stream when it returns `IAsyncEnumerable<T>`,
`ChannelReader<T>`, `Task<IAsyncEnumerable<T>>` or `Task<ChannelReader<T>>`, or
when it accepts `ChannelReader<T>`/`IAsyncEnumerable<T>` for client-to-server
streams.

```csharp
// Server to client
public async IAsyncEnumerable<int> Counter(
    int count, int delay, [EnumeratorCancellation] CancellationToken cancellationToken)
{
    for (var i = 0; i < count; i++)
    {
        cancellationToken.ThrowIfCancellationRequested();
        yield return i;
        await Task.Delay(delay, cancellationToken);
    }
}

// Client to server
public async Task UploadStream(ChannelReader<string> stream)
{
    while (await stream.WaitToReadAsync())
        while (stream.TryRead(out var item)) { /* ... */ }
}
```

- .NET client: `StreamAsync<T>` / `StreamAsChannelAsync<T>`; send a stream with
  `SendAsync`/`InvokeAsync` passing an `IAsyncEnumerable<T>` or `ChannelReader<T>`.
- JavaScript client: `connection.stream(...).subscribe({ next, error, complete })`;
  send with a `signalR.Subject` argument.
- Streams are point-to-point between one client and the server; there is no
  `Clients.All.StreamAsync`. Use `SendAsync` for broadcast updates.
- `MaximumParallelInvocationsPerClient` does not limit streaming invocations;
  enforce your own limit in a wrapper if needed.

## Pitfalls

- Calling a hub method fire-and-forget: the invocation may end before the work
  finishes. Await it.
- Assuming `Context.User` reflects role/claim changes made after connect (see
  [auth-and-groups.md](auth-and-groups.md)).
- Registering client handlers after starting the connection and losing the
  first messages.
- Treating a group as an authorization boundary: it isn't one.

## Sources

- Microsoft Learn: [Use hubs in ASP.NET Core SignalR](https://learn.microsoft.com/aspnet/core/signalr/hubs)
- Microsoft Learn: [SignalR HubContext](https://learn.microsoft.com/aspnet/core/signalr/hubcontext)
- Microsoft Learn: [ASP.NET Core SignalR .NET client](https://learn.microsoft.com/aspnet/core/signalr/dotnet-client)
- Microsoft Learn: [ASP.NET Core SignalR JavaScript client](https://learn.microsoft.com/aspnet/core/signalr/javascript-client)
- Microsoft Learn: [Use streaming in ASP.NET Core SignalR](https://learn.microsoft.com/aspnet/core/signalr/streaming)
- Microsoft Learn: [Host ASP.NET Core SignalR in background services](https://learn.microsoft.com/aspnet/core/signalr/background-services)
- Microsoft Learn: [ASP.NET Core SignalR configuration](https://learn.microsoft.com/aspnet/core/signalr/configuration)
