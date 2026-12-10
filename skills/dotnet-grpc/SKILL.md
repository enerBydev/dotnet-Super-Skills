---
name: dotnet-grpc
description: >
  gRPC in .NET and ASP.NET Core: .proto contracts and Protobuf messages,
  Grpc.Tools code generation, service implementation, interceptors, RpcException
  and status codes, Grpc.Net.Client channels, deadlines, cancellation, retries,
  CallCredentials auth, streaming, gRPC-Web and JSON transcoding. Úsala para
  servicios gRPC, proto, protobuf, canales y clientes gRPC, errores RpcException,
  deadlines, streaming, gRPC-Web o transcoding JSON.
metadata:
  tech:
    - grpc
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# gRPC (.NET)

## When to use

- Contract-first RPC between services, polyglot systems, low-latency or
  high-throughput internal APIs.
- Any streaming shape: server, client or bidirectional.
- `.proto` design, C# code generation, service implementation, interceptors.
- gRPC client channels, deadlines, cancellation, retries, auth metadata.
- Browser access: gRPC-Web or JSON transcoding.

| Need | Choose |
| --- | --- |
| Internal service-to-service, typed contract, streaming | gRPC |
| Public API, cacheable resources, JSON/OpenAPI, simple CRUD | REST / minimal APIs |
| Server push to browser clients, groups, hub semantics | SignalR |
| Browser must call gRPC | gRPC-Web (server streaming only) or JSON transcoding |

For ASP.NET Core hosting and middleware load `dotnet-aspnetcore`; for DI
lifetimes `dotnet-core`; for a Blazor WebAssembly gRPC-Web client
`dotnet-blazor`; for real-time hubs `dotnet-signalr`.

## Checklist

1. **Contract**: is the `.proto` shared? Are field numbers stable, with
   `reserved` for removed fields? Is the package versioned (`greet.v1`)?
2. **Codegen**: `Grpc.Tools` plus a `<Protobuf>` item; `GrpcServices` set per
   project (`Server`, `Client`, `Both`, `None`). Generated code is a build
   artifact, never committed.
3. **Transport**: gRPC needs HTTP/2 and should use TLS in production. Plain
   HTTP/2 (h2c) requires an endpoint explicitly configured for HTTP/2.
   gRPC-Web and JSON transcoding also need HTTP/1.1.
4. **Auth**: `[Authorize]` on the service or method; bearer token in
   `Metadata` or `CallCredentials`; client certificates for mutual TLS.
5. **Deadlines**: every call should have one; propagate it downstream with
   `EnableCallContextPropagation` and pass `ServerCallContext.CancellationToken`
   to async work.
6. **Errors**: throw `RpcException` with a canonical `StatusCode`; keep
   `EnableDetailedErrors` for development only.
7. **Client**: reuse the channel, call asynchronously, retry only methods that
   are safe to repeat.

## References

| File | Load when |
| --- | --- |
| [references/services-protobuf.md](references/services-protobuf.md) | .proto design, code generation, service implementation, interceptors, RpcException and status codes, validation, versioning |
| [references/clients-channels.md](references/clients-channels.md) | Grpc.Net.Client, channel reuse, client factory and DI, deadlines, cancellation, retries, auth headers |
| [references/streaming-interop.md](references/streaming-interop.md) | Streaming call shapes, gRPC-Web, JSON transcoding, performance |

## Golden rules

- A channel is long-lived and thread-safe; clients are cheap. Reuse the
  channel and create clients per call site.
- Never block on a gRPC call (`Task.Result`, `.Wait()`): it causes thread-pool
  starvation and possible deadlocks.
- There is no default deadline; set one on every call.
- Fail with `RpcException` and a canonical status code. A raw exception
  becomes `UNKNOWN` with a generic message.
- Always dispose streaming calls and complete streams gracefully.
- Proto compatibility: never reuse a field number; `reserved` removed fields.
- Browser gRPC-Web supports unary and server streaming only.
