---
name: dotnet-signalr
description: >
  SignalR real-time messaging for ASP.NET Core: hubs and strongly typed hubs,
  IHubContext, .NET and JavaScript clients, groups and users, hub authentication
  and authorization, streaming, scale-out with Azure SignalR Service or a Redis
  backplane, sticky sessions, keepalive, reconnect and stateful reconnect.
  Úsala para WebSockets en vivo, chat, notificaciones push, grupos, tokens de
  acceso en hubs y conexiones que se caen o no escalan.
metadata:
  tech:
    - signalr
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# SignalR

## When to use

- Real-time server push: hubs, client methods, groups, users, streaming.
- Hub authentication/authorization, access tokens and user identity.
- Scale-out problems: sticky sessions, backplane, Azure SignalR Service.
- Connection troubleshooting: keepalive, timeouts, reconnect, message size.

For general `Program.cs` hosting, middleware and CORS load `dotnet-aspnetcore`;
for DI lifetimes and background services load `dotnet-core`.

## Decision checklist

1. **Transport**: WebSockets preferred; Server-Sent Events and Long Polling are
   fallbacks. `SkipNegotiation` only works with WebSockets as the sole
   transport (and not with Azure SignalR Service).
2. **Hosting model**: single process, Azure App Service, containers, or a farm
   behind a load balancer?
3. **Scale**: single server; Azure SignalR Service (Azure, no sticky sessions
   needed); Redis backplane (own infrastructure, sticky sessions required).
4. **Auth**: browser cookies vs bearer tokens (recommended for non-browser
   clients); `[Authorize]` on the hub or per method; default or custom
   `IUserIdProvider`.
5. **Payload size/rate**: 32 KB is the default receive limit; use streaming or
   an HTTP/blob endpoint for large data instead of raising it.

## References

| File | Load when |
| --- | --- |
| [references/hubs-and-clients.md](references/hubs-and-clients.md) | Hub design, `IHubContext`, strongly typed hubs, lifecycle, .NET/JS clients, streaming |
| [references/auth-and-groups.md](references/auth-and-groups.md) | `[Authorize]`, access tokens, user identity, groups, claims, auth refresh |
| [references/scale-and-reliability.md](references/scale-and-reliability.md) | Backplane/Azure SignalR Service, sticky sessions, reconnect, keepalive, limits |

## Golden rules

- A hub instance lives for one invocation: no mutable state in fields; use a
  singleton service or `Context.Items` instead.
- `await` every `SendAsync`/`InvokeAsync`; a fire-and-forget call can outlive
  the hub method.
- Send from outside a hub through `IHubContext<THub>`; never instantiate a hub
  through DI.
- Groups are in-memory and are not restored after reconnect: rejoin them in
  `OnConnectedAsync`, and never treat a group as a security boundary.
- With more than one server, configure sticky sessions unless you use Azure
  SignalR Service (or WebSockets-only clients with `SkipNegotiation`).
- Always use HTTPS: browser WebSocket/SSE connections carry the access token in
  the query string, which proxies and servers may log.
