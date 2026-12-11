---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-grpc`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# gRPC (.NET)

## Cuándo usarla

- RPC contract-first entre servicios, sistemas políglotas, APIs internas de baja
  latencia o alto throughput.
- Cualquier forma de streaming: servidor, cliente o bidireccional.
- Diseño de `.proto`, generación de código C#, implementación de servicios,
  interceptores.
- Canales de cliente gRPC, deadlines, cancelación, reintentos, metadatos de auth.
- Acceso desde navegador: gRPC-Web o transcoding JSON.

| Necesidad | Elige |
| --- | --- |
| Servicio a servicio interno, contrato tipado, streaming | gRPC |
| API pública, recursos cacheables, JSON/OpenAPI, CRUD simple | REST / minimal APIs |
| Push del servidor a clientes de navegador, grupos, semántica de hub | SignalR |
| El navegador debe llamar a gRPC | gRPC-Web (solo server streaming) o transcoding JSON |

Para hosting ASP.NET Core y middleware carga `dotnet-aspnetcore`; para ciclos
de vida DI `dotnet-core`; para un cliente gRPC-Web en Blazor WebAssembly
`dotnet-blazor`; para hubs en tiempo real `dotnet-signalr`.

## Checklist

1. **Contrato**: ¿se comparte el `.proto`? ¿Los números de campo son estables,
   con `reserved` para los eliminados? ¿El paquete está versionado (`greet.v1`)?
2. **Codegen**: `Grpc.Tools` más un item `<Protobuf>`; `GrpcServices` configurado
   por proyecto (`Server`, `Client`, `Both`, `None`). El código generado es un
   artefacto de build, nunca se commitea.
3. **Transporte**: gRPC necesita HTTP/2 y debería usar TLS en producción.
   HTTP/2 en claro (h2c) requiere un endpoint configurado explícitamente para
   HTTP/2. gRPC-Web y el transcoding JSON también necesitan HTTP/1.1.
4. **Auth**: `[Authorize]` en el servicio o método; bearer token en `Metadata` o
   `CallCredentials`; certificados de cliente para mutual TLS.
5. **Deadlines**: toda llamada debería tener uno; propágalo aguas abajo con
   `EnableCallContextPropagation` y pasa `ServerCallContext.CancellationToken`
   al trabajo async.
6. **Errores**: lanza `RpcException` con un `StatusCode` canónico; mantén
   `EnableDetailedErrors` solo para desarrollo.
7. **Cliente**: reutiliza el canal, llama asíncronamente, reintenta solo métodos
   seguros de repetir.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/services-protobuf.md](references/services-protobuf.md) | Diseño de .proto, generación de código, implementación de servicios, interceptores, RpcException y status codes, validación, versionado |
| [references/clients-channels.md](references/clients-channels.md) | Grpc.Net.Client, reutilización de canales, client factory y DI, deadlines, cancelación, reintentos, cabeceras de auth |
| [references/streaming-interop.md](references/streaming-interop.md) | Formas de llamada en streaming, gRPC-Web, transcoding JSON, rendimiento |

## Reglas de oro

- Un canal es de vida larga y thread-safe; los clientes son baratos. Reutiliza
  el canal y crea clientes por punto de uso.
- Nunca bloquees una llamada gRPC (`Task.Result`, `.Wait()`): provoca thread-pool
  starvation y posibles deadlocks.
- No hay deadline por defecto; fíjalo en cada llamada.
- Falla con `RpcException` y un status code canónico. Una excepción cruda se
  convierte en `UNKNOWN` con un mensaje genérico.
- Siempre libera las llamadas en streaming y completa los streams de forma ordenada.
- Compatibilidad de proto: nunca reutilices un número de campo; `reserved` para
  los eliminados.
- gRPC-Web en navegador solo soporta unary y server streaming.
