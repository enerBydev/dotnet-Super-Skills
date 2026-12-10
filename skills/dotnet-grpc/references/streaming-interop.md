---
title: gRPC streaming, gRPC-Web, JSON transcoding and performance
skill: dotnet-grpc
tech:
  - grpc
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/grpc/client
  - https://learn.microsoft.com/aspnet/core/grpc/grpcweb
  - https://learn.microsoft.com/aspnet/core/grpc/json-transcoding
  - https://learn.microsoft.com/aspnet/core/grpc/performance
  - https://learn.microsoft.com/aspnet/core/grpc/error-handling
license: CC-BY-4.0
---

# Streaming, interop and performance

> Distilled from the official documentation with attribution (CC BY 4.0).

## The four method types

```protobuf
service Example {
  rpc Unary        (Request) returns (Response);
  rpc ServerStream (Request) returns (stream Response);
  rpc ClientStream (stream Request) returns (Response);
  rpc Duplex       (stream Request) returns (stream Response);
}
```

## Server-side shapes

| Shape | Method signature |
| --- | --- |
| Unary | `Task<Response> M(Request, ServerCallContext)` |
| Server streaming | `Task M(Request, IServerStreamWriter<Response>, ServerCallContext)` |
| Client streaming | `Task<Response> M(IAsyncStreamReader<Request>, ServerCallContext)` |
| Bidirectional | `Task M(IAsyncStreamReader<Request>, IServerStreamWriter<Response>, ServerCallContext)` |

- Read with `await foreach (var m in requestStream.ReadAllAsync())` or
  `await requestStream.MoveNext()`; write with `await responseStream.WriteAsync(m)`.
- Check `context.CancellationToken` in long loops: a server-streaming call can
  only be stopped by the client canceling it.

## Client-side shapes

```csharp
// Server streaming
using var call = client.SayHellos(new HelloRequest { Name = "World" });
await foreach (var response in call.ResponseStream.ReadAllAsync())
{
    Console.WriteLine(response.Message);
}

// Client streaming
using var upload = client.AccumulateCount();
await upload.RequestStream.WriteAsync(new CounterRequest { Count = 1 });
await upload.RequestStream.CompleteAsync();
var total = await upload;

// Bidirectional
using var duplex = client.Echo();
var readTask = Task.Run(async () =>
{
    await foreach (var response in duplex.ResponseStream.ReadAllAsync())
    {
        Console.WriteLine(response.Message);
    }
});
await duplex.RequestStream.WriteAsync(new EchoMessage { Message = "hi" });
await duplex.RequestStream.CompleteAsync();
await readTask;
```

- Every streaming call type implements `IDisposable`: dispose it or leaks
  remain on both client and server.
- Complete streams gracefully: client calls
  `RequestStream.CompleteAsync()` after the last message and reads the
  response stream to the end. `RequestStream.WriteAsync` is not
  thread-safe: one writer at a time, use a `Channel<T>` to feed it from many
  producers.
- Response headers: `await call.ResponseHeadersAsync`. Trailers:
  `call.GetTrailers()` after the response completes, or `ex.Trailers` on
  `RpcException`.

## gRPC-Web (browsers)

- Browsers cannot call HTTP/2 gRPC directly; gRPC-Web is the bridge.
- Server: package `Grpc.AspNetCore.Web`, `app.UseGrpcWeb();` and
  `.EnableGrpcWeb()` per service (or `new GrpcWebOptions { DefaultEnabled = true }`).
  No service code changes.
- CORS: allow the origin and expose the gRPC headers
  (`Grpc-Status`, `Grpc-Message`, `Grpc-Encoding`, `Grpc-Accept-Encoding`,
  `Grpc-Status-Details-Bin`) with `WithExposedHeaders`.
- .NET client (Blazor WebAssembly): package `Grpc.Net.Client.Web` and
  `GrpcChannelOptions.HttpHandler = new GrpcWebHandler(new HttpClientHandler())`.
  `GrpcWebMode.GrpcWebText` (base64) is required for server streaming in
  browsers.
- Streaming limits: browser gRPC-Web clients support unary and server
  streaming only; client and bidirectional streaming are not supported.
  .NET gRPC-Web clients cannot use them over HTTP/1.1 either. ASP.NET Core on
  Azure App Service or IIS does not support bidirectional streaming.
- Protocol: gRPC-Web works over HTTP/1.1 and HTTP/2. To serve both, configure
  Kestrel with `Http1AndHttp2`; on one port that requires TLS for ALPN.

## JSON transcoding

- Makes a gRPC service callable as a REST/JSON API: HTTP verbs, route binding,
  JSON bodies. gRPC still works on the same service.
- Setup: package `Microsoft.AspNetCore.Grpc.JsonTranscoding`,
  `builder.Services.AddGrpc().AddJsonTranscoding();`,
  `<IncludeHttpRuleProtos>true</IncludeHttpRuleProtos>` in the project, and
  annotate methods:

```protobuf
import "google/api/annotations.proto";

service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply) {
    option (google.api.http) = { get: "/v1/greeter/{name}" };
  }
}
```

- `GET /v1/greeter/world` returns `{ "message": "Hello world" }`.
- Streaming: only server streaming is supported (line-delimited JSON);
  client and bidirectional streaming are not.
- Transcoding vs gRPC-Web: gRPC-Web keeps Protobuf and a generated gRPC
  client; transcoding exposes plain JSON REST so the browser needs no gRPC
  client. Transcoding runs in-process, avoiding an extra network hop
  compared to grpc-gateway.

## Performance

- Reuse channels; never create one per call.
- Use async APIs everywhere; blocking calls cause thread-pool starvation.
- HTTP/2 multiplexes calls over one connection, limited by the server's max
  concurrent streams (commonly 100). Extra calls queue. The channel already
  enables `EnableMultipleHttp2Connections`; if you supply your own
  `SocketsHttpHandler`, set it to `true`. Raising the server limit is not
  recommended (write contention, TCP head-of-line blocking).
- Load balancing: L4 balancers pin a whole HTTP/2 connection to one endpoint.
  Use L7 proxies (Envoy, YARP, Linkerd) or client-side load balancing.
- Keep-alive pings (`KeepAlivePingDelay`, `KeepAlivePingTimeout` on
  `SocketsHttpHandler`) keep idle connections open, but only enable them if
  the server supports pings: otherwise it may respond with `GOAWAY`.
- Large messages: receive limit defaults to 4 MB. Avoid single messages over
  85 KB binary payloads (large object heap); prefer streaming chunks for
  files. `UnsafeByteOperations.UnsafeWrap` avoids copies of `ByteString`
  (Google.Protobuf >= 3.15.0), but the buffer must not be modified meanwhile.
- Flow control: for services receiving messages larger than 768 KB, raise
  Kestrel's `Http2.InitialStreamWindowSize` / `InitialConnectionWindowSize`
  (connection window >= stream window), at the cost of memory.
- High-throughput alternative: replace many unary calls with one
  bidirectional stream. It removes HTTP/2 request overhead per message, but
  adds reconnection logic and loses per-call retries.
- Same-machine calls: Unix domain sockets or named pipes beat TCP.
