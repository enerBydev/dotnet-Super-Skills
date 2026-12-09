---
title: SignalR authentication, authorization and groups
skill: dotnet-signalr
tech:
  - signalr
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/signalr/authn-and-authz
  - https://learn.microsoft.com/aspnet/core/signalr/groups
  - https://learn.microsoft.com/aspnet/core/signalr/configuration
  - https://learn.microsoft.com/aspnet/core/signalr/security
license: CC-BY-4.0
---

# Authentication, authorization and groups

> Distilled from the official ASP.NET Core SignalR documentation with
> attribution (CC BY 4.0).

## [Authorize] on hubs and methods

By default anyone can call any hub method. Require authentication at the hub
level:

```csharp
[Authorize]
public class ChatHub : Hub
{
    public Task Send(string message) => Clients.All.SendAsync("Receive", message);

    [Authorize("Administrators")]
    public void BanUser(string userName) { }
}
```

- Class-level `[Authorize]`: an unauthenticated client fails the negotiate or
  WebSocket handshake with HTTP 401 (or a 302 redirect when cookie
  authentication redirects to a login page) and the connection isn't created.
- Method-level `[Authorize]`: the hub stays reachable anonymously, but a
  disallowed invocation returns an error to the caller.
- Policies: `[Authorize("PolicyName")]` uses a registered authorization policy.
- Authorization handlers receive a `HubInvocationContext` resource (caller
  context, hub method name, arguments), so a requirement can inspect the
  method being invoked.

## User identity

A user can have several connections (desktop, phone...). `Clients.User(id)`
targets all of them.

- The default user identifier is `ClaimTypes.NameIdentifier` from
  `Context.User`.
- Replace it with an `IUserIdProvider` and register it:

```csharp
public class EmailBasedUserIdProvider : IUserIdProvider
{
    public string GetUserId(HubConnectionContext connection)
        => connection.User?.FindFirst(ClaimTypes.Email)?.Value!;
}

builder.Services.AddSingleton<IUserIdProvider, EmailBasedUserIdProvider>();
```

- The identifier must be unique among users: a non-unique value (for example a
  non-unique `Name` claim) can deliver a message to the wrong user. User and
  group names are case-sensitive.
- Windows authentication doesn't provide a Name Identifier claim, so it needs a
  custom provider (for example using the Windows identity name or SID).

## Access tokens

| Client | Option |
| --- | --- |
| .NET | `options.AccessTokenProvider` in `WithUrl` |
| JavaScript | `accessTokenFactory` in `withUrl` |
| Java | `withAccessTokenProvider` |

- Browser WebSocket and Server-Sent Events APIs can't set an `Authorization`
  header, so the browser client sends the token as the `access_token` query
  string. Non-browser clients (.NET, Java) send it in the header.
- The token function is called before **every** HTTP request: renew the token
  inside it when needed.
- With JWT Bearer, read the token from the query string only for the hub path:

```csharp
options.Events = new JwtBearerEvents
{
    OnMessageReceived = context =>
    {
        var accessToken = context.Request.Query["access_token"];
        var path = context.HttpContext.Request.Path;
        if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs/chat"))
            context.Token = accessToken;
        return Task.CompletedTask;
    }
};
```

- Always use HTTPS, and beware access-token logging: the query string ends up
  in server and proxy logs. Raise the `Microsoft.AspNetCore.Hosting` logger to
  `Warning` or filter the value if that matters.
- Cookies work for browser clients with no extra setup. Cookie auth is not
  recommended for non-browser clients; use bearer tokens instead. Starting with
  ASP.NET Core 10, known API endpoints return 401/403 instead of redirecting to
  a login page.

## The principal is cached

SignalR captures the authenticated principal when the connection is created
and reuses it for the connection's lifetime, even for transports that
re-authenticate every HTTP request (Long Polling, Server-Sent Events).

- Role or claim changes (or token revocation) do **not** affect an existing
  connection: `[Authorize(Roles = "Editor")]` keeps working until the
  connection closes.
- Options: close connections so clients re-authenticate
  (`CloseOnAuthenticationExpiration` on `MapHub`), or check current roles and
  claims from a data store inside hub methods.

### Authentication refresh (.NET 11+)

Instead of reconnecting when the token expires, a client can refresh the
credentials of an open connection:

```csharp
app.MapHub<ChatHub>("/chat", options =>
{
    options.CloseOnAuthenticationExpiration = true;
    options.EnableAuthenticationRefresh = true;
    options.OnAuthenticationRefresh = context =>
        Task.FromResult(context.NewUser.HasClaim("tenant", "contoso"));
});
```

- Enabling it adds a `POST`-only `/refresh` endpoint next to `/negotiate`
  (`/chat/refresh` for a hub at `/chat`). Proxies and firewalls must forward it.
- The refreshed principal must map to the same SignalR user; it replaces
  `Context.User` but never changes `Context.UserIdentifier` or `Clients.User`
  routing. A different user id, or a callback returning `false`, yields 403.
- `MaximumAuthenticationExpiration` caps how far a refresh can extend.
- .NET client: `RefreshAuthenticationAsync()`; automatic refresh is on by
  default and configurable with `WithAuthenticationRefresh`. JavaScript:
  `refreshAuthentication()` / `withAuthenticationRefresh()`.
- Hub: override `OnAuthenticationRefreshedAsync` to react after the principal
  is applied.

## Groups

Groups are named sets of connections; they are the recommended way to target
one or many connections because the application manages them.

```csharp
public async Task JoinRoom(string room)
{
    await Groups.AddToGroupAsync(Context.ConnectionId, room);
    await Clients.Group(room).SendAsync("Joined", Context.ConnectionId);
}
```

- Adding the same connection twice is safe (no exception). Group names are
  case-sensitive.
- **Membership isn't preserved when a connection reconnects**: rejoin in
  `OnConnectedAsync` (or on the client after reconnect).
- Groups live in server memory: they don't survive a restart and you can't
  count members when scaled out. Use Azure SignalR Service when membership must
  be persisted.
- Groups are **not a security feature**: claims can expire and be revoked, a
  group membership can't. If a user's access is revoked, remove them from the
  group explicitly.
- Derive group names on the server from trusted data (user claims, tenant,
  resource ids). Never let a client choose an arbitrary group and assume it is
  authorized to receive its messages.
- `Clients.User(id)` complements groups: it follows the user across
  connections, while a group follows connections.

## CORS for hub connections

CORS must allow the exact origins, the `GET`, `POST` and `DELETE` methods
(`DELETE` cleans up Long Polling connections) and credentials (needed for
cookie-based sticky sessions, even without authentication). Call `UseCors`
before `MapHub`, or apply a named policy with `RequireCors`/`[EnableCors]`.

## Sources

- Microsoft Learn: [SignalR authentication and authorization](https://learn.microsoft.com/aspnet/core/signalr/authn-and-authz)
- Microsoft Learn: [Manage users and groups in SignalR](https://learn.microsoft.com/aspnet/core/signalr/groups)
- Microsoft Learn: [ASP.NET Core SignalR configuration](https://learn.microsoft.com/aspnet/core/signalr/configuration)
- Microsoft Learn: [Security considerations in ASP.NET Core SignalR](https://learn.microsoft.com/aspnet/core/signalr/security)
