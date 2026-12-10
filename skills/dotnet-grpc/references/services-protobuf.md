---
title: gRPC services and Protobuf contracts
skill: dotnet-grpc
tech:
  - grpc
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/grpc/basics
  - https://learn.microsoft.com/aspnet/core/grpc/protobuf
  - https://learn.microsoft.com/aspnet/core/grpc/aspnetcore
  - https://learn.microsoft.com/aspnet/core/grpc/interceptors
  - https://learn.microsoft.com/aspnet/core/grpc/error-handling
  - https://learn.microsoft.com/aspnet/core/grpc/versioning
  - https://learn.microsoft.com/aspnet/core/grpc/configuration
license: CC-BY-4.0
---

# Services and Protobuf contracts

> Distilled from the official documentation with attribution (CC BY 4.0).

## .proto contract

```protobuf
syntax = "proto3";

option csharp_namespace = "GrpcGreeter";
package greet.v1;

service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
}

message HelloRequest { string name = 1; }
message HelloReply { string message = 1; }
```

- Contract-first: the `.proto` defines the service and its messages; it is the
  shared source of truth between server and clients in any language.
- `package` acts like a namespace and is used for the service address. Include
  a version (`greet.v1`) so `greet.v1.Greeter` and `greet.v2.Greeter` can be
  hosted side by side.
- Field numbers identify fields on the wire. Use `underscore_separated_names`
  (style guide); C# properties are generated in PascalCase.

## Protobuf <-> .NET mapping

| Protobuf | C# |
| --- | --- |
| `int32`, `sint32`, `sfixed32` | `int` |
| `int64`, `sint64`, `sfixed64` | `long` |
| `uint32`, `fixed32` / `uint64`, `fixed64` | `uint` / `ulong` |
| `string` / `bytes` | `string` / `ByteString` |
| `repeated T` | `RepeatedField<T>` (implements `IList<T>`) |
| `map<K,V>` | `MapField<TKey,TValue>` (implements `IDictionary`) |
| `google.protobuf.Timestamp` | `Timestamp` (`FromDateTimeOffset`, `ToDateTimeOffset`) |
| `google.protobuf.Duration` | `Duration` (`FromTimeSpan`, `ToTimeSpan`) |

- Scalar values always have a default and cannot be `null` (including
  `string` and `ByteString`).
- Nullable: import `google/protobuf/wrappers.proto`
  (`google.protobuf.Int32Value age = 5;` generates `int?`).
- Dates/times: import `google/protobuf/timestamp.proto` and
  `duration.proto`. `Timestamp` works in UTC.
- `decimal` has no native Protobuf type: model a custom message
  (`int64 units` + `sfixed32 nanos`) or use `double` with care.
- Conditional/unknown payloads: `google.protobuf.Any` (`Any.Pack`,
  `Unpack<T>`), `oneof` (generated `ResultCase` enum) and
  `google.protobuf.Value` (dynamic JSON-like values, `Value.Parser.ParseJson`).

## Code generation

```xml
<ItemGroup>
  <PackageReference Include="Grpc.AspNetCore" Version="..." />
  <Protobuf Include="Protos\greet.proto" GrpcServices="Server" />
</ItemGroup>
```

- `Grpc.Tools` (included by the `Grpc.AspNetCore` metapackage) generates C#
  from `<Protobuf>` items on every build; the output lives in `obj/` and is
  never committed.
- `GrpcServices` valid values: `Both` (default), `Server`, `Client`, `None`.
  Set `Server` in services and `Client` in client projects.
- Client projects reference `Grpc.Tools` directly with
  `PrivateAssets="all"` (build-time only) plus `Google.Protobuf` and
  `Grpc.Net.Client`.
- Generated server asset: abstract `Greeter.GreeterBase`; client asset:
  concrete `Greeter.GreeterClient` with `SayHelloAsync` per RPC.

## Service implementation (ASP.NET Core)

```csharp
builder.Services.AddGrpc();

var app = builder.Build();
app.MapGrpcService<GreeterService>();
```

```csharp
public class GreeterService(ILogger<GreeterService> logger) : Greeter.GreeterBase
{
    public override Task<HelloReply> SayHello(HelloRequest request, ServerCallContext context)
        => Task.FromResult(new HelloReply { Message = $"Hello {request.Name}" });
}
```

- `AddGrpc()` registers the services; `MapGrpcService<T>()` adds each service to
  routing. gRPC shares the ASP.NET Core pipeline with MVC/minimal APIs.
- Services get full DI (any lifetime) and logging.
- `ServerCallContext` exposes method, host, headers, trailers, deadline and
  `CancellationToken`; `context.GetHttpContext()` gives the full `HttpContext`
  (for example `httpContext.User` or client certificates).
- A non-web project can host gRPC with `Microsoft.NET.Sdk` plus
  `<FrameworkReference Include="Microsoft.AspNetCore.App" />`.
- Kestrel endpoints for gRPC require HTTP/2 and should use TLS. Without TLS,
  the endpoint must be configured as HTTP/2-only (`HttpProtocols.Http2`),
  because a mixed HTTP/1.1+HTTP/2 endpoint needs ALPN negotiation over TLS.

## Interceptors

- A class deriving from `Interceptor`, configured for a channel (client) or a
  service (server); good for logging, monitoring, auth and validation.
- Server overrides: `UnaryServerHandler`, `ClientStreamingServerHandler`,
  `ServerStreamingServerHandler`, `DuplexStreamingServerHandler`.
- Client overrides: `AsyncUnaryCall`, `AsyncClientStreamingCall`,
  `AsyncServerStreamingCall`, `AsyncDuplexStreamingCall`, `BlockingUnaryCall`.
  A blocking call is not intercepted by `AsyncUnaryCall` and vice versa.
- `continuation` invokes the next interceptor or the final handler; `context`
  carries metadata, deadline and cancellation.
- Register server interceptors globally with `AddGrpc(o => o.Interceptors...)`
  or per service with `AddServiceOptions<TService>`. They run in registration
  order, global ones first, with per-request lifetime by default.
- Register a client interceptor with `channel.Intercept(...)` (returns a
  `CallInvoker`) or `.AddInterceptor<T>()` on `AddGrpcClient`.
- Interceptors operate on the gRPC layer (deserialized messages); middleware
  runs first on raw HTTP/2 and covers all requests.

## Errors: RpcException and status codes

- Success is `OK`. Failure is a status code plus an optional message string.
- Throw `RpcException(new Status(StatusCode.InvalidArgument, "Name is required."))`
  on the server; the client receives the same status and detail.
- Any other exception becomes `UNKNOWN` with the generic message
  `Exception was thrown by handler`: the real message is hidden to avoid leaking
  sensitive data. `EnableDetailedErrors = true` (development only) exposes it.
- Client: await the call inside `try/catch (RpcException ex)` and inspect
  `ex.StatusCode` and `ex.Status.Detail`. Common cases: server error status,
  `UNAVAILABLE` (connection failure), `CANCELLED` (token canceled),
  `DEADLINE_EXCEEDED` (deadline expired).
- Rich errors: `Grpc.StatusProto` package with `Google.Rpc.Status`,
  `BadRequest`, `ErrorInfo`, `ToRpcException()` on the server and
  `GetRpcStatus()?.GetDetail<BadRequest>()` on the client. Errors travel in
  headers, commonly limited to 8 KB, so keep them small.

Canonical codes (choose the most specific one):

| Code | Use |
| --- | --- |
| `InvalidArgument` | Malformed or invalid request fields |
| `NotFound` | Referenced entity does not exist |
| `AlreadyExists` | Duplicate create |
| `PermissionDenied` / `Unauthenticated` | Not allowed / no valid identity |
| `FailedPrecondition` | State does not allow the operation |
| `ResourceExhausted` | Quota or rate limit |
| `Unavailable` | Transient failure; retryable |
| `DeadlineExceeded` | Deadline expired |
| `Cancelled` | Caller canceled |
| `Unimplemented` | Unknown service/method |

## Validation

- No automatic model validation like MVC: validate request messages at the
  start of the method and fail with `InvalidArgument`.
- Aggregate field problems in a rich `BadRequest` payload
  (`FieldViolations`) so clients can display per-field errors.
- Remember Protobuf defaults: an unset string is `""`, an unset int is `0`.
  Use wrapper types when "not set" must be distinguishable.

## Versioning rules

- Non-breaking: add a service, a method, a field to request/response, an enum
  value.
- Binary breaking (update client assembly): remove a field (`reserved` the
  number and name), rename a message, nest/unnest, change `csharp_namespace`.
- Protocol breaking: change a field number or to an incompatible type, rename
  package/service/method, remove a service or method (client gets
  `UNIMPLEMENTED`).
- Behavior breaking: new required field that old clients do not send.

## Sources

- Microsoft Learn: [gRPC services with C#](https://learn.microsoft.com/aspnet/core/grpc/basics)
- Microsoft Learn: [Create Protobuf messages for .NET apps](https://learn.microsoft.com/aspnet/core/grpc/protobuf)
- Microsoft Learn: [gRPC services with ASP.NET Core](https://learn.microsoft.com/aspnet/core/grpc/aspnetcore)
- Microsoft Learn: [gRPC interceptors on .NET](https://learn.microsoft.com/aspnet/core/grpc/interceptors)
- Microsoft Learn: [Error handling with gRPC on .NET](https://learn.microsoft.com/aspnet/core/grpc/error-handling)
- Microsoft Learn: [Versioning gRPC services](https://learn.microsoft.com/aspnet/core/grpc/versioning)
- Microsoft Learn: [gRPC for .NET configuration](https://learn.microsoft.com/aspnet/core/grpc/configuration)
