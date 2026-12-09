---
title: SignalR scale-out, reconnect and reliability
skill: dotnet-signalr
tech:
  - signalr
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/signalr/scale
  - https://learn.microsoft.com/aspnet/core/signalr/redis-backplane
  - https://learn.microsoft.com/aspnet/core/signalr/publish-to-azure-web-app
  - https://learn.microsoft.com/aspnet/core/signalr/configuration
  - https://learn.microsoft.com/aspnet/core/signalr/security
  - https://learn.microsoft.com/aspnet/core/signalr/javascript-client
  - https://learn.microsoft.com/aspnet/core/signalr/dotnet-client
license: CC-BY-4.0
---

# Scale-out, reconnect and reliability

> Distilled from the official ASP.NET Core SignalR documentation with
> attribution (CC BY 4.0).

## Sticky sessions come first

SignalR requires that the same server process handles all HTTP requests of a
connection. On a farm, enable sticky sessions (session affinity) unless one of
these is true:

- The app runs on a single server in a single process.
- The app uses Azure SignalR Service (the service handles affinity, not the
  app).
- All clients use **WebSockets only** and the client enables
  `SkipNegotiation`.

The Redis backplane does **not** remove the sticky-session requirement. Azure
App Service provides affinity through Application Request Routing (ARR);
"Session affinity" must be On. Nginx Open Source can use `ip_hash`; Nginx Plus
can use `sticky cookie`. For WebSockets behind Nginx you also need
`proxy_http_version 1.1`, the `Upgrade`/`Connection` headers, `proxy_buffering
off` for Server-Sent Events and a `proxy_read_timeout` longer than the keepalive
(100 s in the documented example).

## Backplane or service?

| Option | When | Trade-offs |
| --- | --- | --- |
| Single instance | Small apps, one process | No cross-server messaging; limited by one machine |
| Azure SignalR Service | Apps hosted on Azure (App Service, VMs, containers) | Recommended by Microsoft; the service holds client connections and acts as backplane; no sticky sessions; app scales by messages, not connections |
| Redis backplane | Apps on your own infrastructure | Requires sticky sessions (except WebSockets-only + `SkipNegotiation`); app must scale by client count; many connection resources per app server |

Azure SignalR Service works as a proxy: clients are redirected to the service,
and each app server keeps only a small constant number of connections to it.

### Redis backplane setup

```csharp
builder.Services.AddSignalR()
    .AddStackExchangeRedis("<connection string>", options =>
    {
        options.Configuration.ChannelPrefix = RedisChannel.Literal("MyApp");
    });
```

Package: `Microsoft.AspNetCore.SignalR.StackExchangeRedis`. Use a distinct
channel prefix per SignalR app that shares one Redis instance, or messages leak
across apps. Redis Cluster works without code changes, but more nodes increase
availability while decreasing backplane throughput (messages go to every node).

Failure behavior: if Redis is down, SignalR throws (messages aren't delivered)
and **doesn't buffer** messages for later. It reconnects automatically when
Redis returns.

Latency matters: a Redis backplane is recommended only when Redis runs in the
same data center as the app; on Azure prefer Azure SignalR Service.

## Connection resources

A SignalR connection is persistent: it stays open while idle, consuming a TCP
connection and memory. Many clients can exhaust a server's connection limit,
producing socket errors and affecting other apps on the same machine. Scale out
to cap connections per server, and avoid hosting SignalR next to unrelated apps
on the same server. On a Windows client OS, IIS allows only 10 concurrent
connections: use Kestrel or IIS Express for development.

## Reconnect

Automatic reconnect is opt-in:

```csharp
// .NET
var connection = new HubConnectionBuilder()
    .WithUrl("https://example.com/chathub")
    .WithAutomaticReconnect()
    .Build();
```

```javascript
// JavaScript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/chathub")
    .withAutomaticReconnect()
    .build();
```

- Defaults: retry after 0, 2, 10 and 30 seconds, then stop after four failed
  attempts. Pass a custom array or an `IRetryPolicy` (`.NET`
  `NextRetryDelay`, JS `nextRetryDelayInMilliseconds`) to change it.
- Initial `start()` failures are not retried by automatic reconnect: retry
  them yourself with a backoff.
- Reconnect produces a **new connection id** on the server (undefined/null in
  the client callback when negotiation is skipped). Rejoin groups after it.
- Events: .NET `Reconnecting`/`Reconnected`/`Closed`; JS
  `onreconnecting`/`onreconnected`/`onclose`.

### Stateful reconnect

Stateful reconnect (introduced in .NET 8, available in 10/11) reduces downtime
after a short network interruption by buffering and ACK-ing messages on both
sides and replaying what the peer missed:

```csharp
app.MapHub<MyHub>("/hubName", options => options.AllowStatefulReconnects = true);
builder.Services.AddSignalR(o => o.StatefulReconnectBufferSize = 100_000); // optional
```

```csharp
var builder = new HubConnectionBuilder()
    .WithUrl("<hub url>")
    .WithStatefulReconnect();
builder.Services.Configure<HubConnectionOptions>(o => o.StatefulReconnectBufferSize = 1000);
```

```javascript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubname")
    .withStatefulReconnect({ bufferSize: 1000 }) // optional
    .build();
```

`StatefulReconnectBufferSize` defaults to 100,000 bytes.

## Keepalive and timeouts

| Side | Option | Default | Guidance |
| --- | --- | --- | --- |
| Server | `KeepAliveInterval` | 15 s | Ping interval to clients |
| Server | `ClientTimeoutInterval` | 30 s | Recommended: 2x `KeepAliveInterval` |
| Server | `HandshakeTimeout` | 15 s | Only raise for extreme latency |
| Client (.NET) | `WithServerTimeout` | 30 s | At least 2x server keepalive |
| Client (.NET) | `WithKeepAliveInterval` | 15 s | Client ping interval |
| Client (JS) | `withServerTimeout` | 30 s | At least 2x server keepalive |
| Client (JS) | `withKeepAliveInterval` | 15 s | ≤ half of server timeout |

When you change one side, change the matching value on the other. Idle
connections behind proxies need the proxy read timeout above the keepalive
interval.

## Message size and limits

| Option | Default | Scope |
| --- | --- | --- |
| `MaximumReceiveMessageSize` | 32 KB | Largest incoming hub message per hub |
| `ApplicationMaxBufferSize` | 64 KB (server), 1 MB (client) | Bytes buffered from the peer before backpressure |
| `TransportMaxBufferSize` | 64 KB (server), 1 MB (client) | Bytes buffered for sending before backpressure |
| `StreamBufferCapacity` | 10 | Items buffered per client upload stream |
| `MaximumParallelInvocationsPerClient` | 1 | Non-streaming invocations per client before queueing |

A message over `MaximumReceiveMessageSize` is logged and the connection is
aborted. Raising the limit (or setting it to `null`) increases memory use per
connection and opens a denial-of-service vector: each message is buffered before
deserialization, and authenticated clients can abuse it too. Prefer uploading
large payloads to an HTTP/blob endpoint and sending only ids or notifications
over the hub. Configure bigger limits per hub with `AddHubOptions<THub>` rather
than globally. Setting a buffer limit to `0` disables it, which is rarely what
you want.

## When to scale out

- More concurrent connections than one server can hold (socket errors,
  memory pressure).
- Messages must reach clients connected to other servers (this always needs a
  backplane).
- You're on Azure and want to decouple connection count from app instances:
  use Azure SignalR Service.

## Sources

- Microsoft Learn: [ASP.NET Core SignalR production hosting and scaling](https://learn.microsoft.com/aspnet/core/signalr/scale)
- Microsoft Learn: [Redis backplane for ASP.NET Core SignalR scale-out](https://learn.microsoft.com/aspnet/core/signalr/redis-backplane)
- Microsoft Learn: [Publish an ASP.NET Core SignalR app to Azure App Service](https://learn.microsoft.com/aspnet/core/signalr/publish-to-azure-web-app)
- Microsoft Learn: [ASP.NET Core SignalR configuration](https://learn.microsoft.com/aspnet/core/signalr/configuration)
- Microsoft Learn: [Security considerations in ASP.NET Core SignalR](https://learn.microsoft.com/aspnet/core/signalr/security)
- Microsoft Learn: [ASP.NET Core SignalR JavaScript client](https://learn.microsoft.com/aspnet/core/signalr/javascript-client)
- Microsoft Learn: [ASP.NET Core SignalR .NET client](https://learn.microsoft.com/aspnet/core/signalr/dotnet-client)
