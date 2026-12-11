---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-signalr`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# SignalR

## Cuándo usarla

- Push en tiempo real desde el servidor: hubs, métodos de cliente, grupos,
  usuarios, streaming.
- Autenticación/autorización de hubs, access tokens e identidad de usuario.
- Problemas de escalado horizontal: sticky sessions, backplane, Azure SignalR Service.
- Depuración de conexiones: keepalive, timeouts, reconexión, tamaño de mensaje.

Para hosting general de `Program.cs`, middleware y CORS carga
`dotnet-aspnetcore`; para ciclos de vida DI y servicios en segundo plano carga
`dotnet-core`.

## Checklist de decisiones

1. **Transporte**: WebSockets preferido; Server-Sent Events y Long Polling son
   fallbacks. `SkipNegotiation` solo funciona con WebSockets como único
   transporte (y no con Azure SignalR Service).
2. **Modelo de hospedaje**: ¿un solo proceso, Azure App Service, contenedores o
   una granja detrás de un balanceador?
3. **Escala**: un solo servidor; Azure SignalR Service (Azure, sin necesidad de
   sticky sessions); backplane Redis (infraestructura propia, sticky sessions
   obligatorias).
4. **Auth**: cookies del navegador frente a bearer tokens (recomendado para
   clientes que no son navegador); `[Authorize]` en el hub o por método;
   `IUserIdProvider` por defecto o personalizado.
5. **Tamaño/ritmo del payload**: 32 KB es el límite de recepción por defecto; usa
   streaming o un endpoint HTTP/blob para datos grandes en vez de subirlo.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/hubs-and-clients.md](references/hubs-and-clients.md) | Diseño del hub, `IHubContext`, hubs fuertemente tipados, ciclo de vida, clientes .NET/JS, streaming |
| [references/auth-and-groups.md](references/auth-and-groups.md) | `[Authorize]`, access tokens, identidad de usuario, grupos, claims, refresco de auth |
| [references/scale-and-reliability.md](references/scale-and-reliability.md) | Backplane/Azure SignalR Service, sticky sessions, reconexión, keepalive, límites |

## Reglas de oro

- Una instancia de hub vive una invocación: nada de estado mutable en campos;
  usa un servicio singleton o `Context.Items`.
- `await` en todo `SendAsync`/`InvokeAsync`; una llamada fire-and-forget puede
  sobrevivir al método del hub.
- Envía desde fuera de un hub mediante `IHubContext<THub>`; nunca instancies un
  hub por DI.
- Los grupos son en memoria y no se restauran tras reconectar: vuelve a unirte en
  `OnConnectedAsync`, y nunca trates un grupo como frontera de seguridad.
- Con más de un servidor, configura sticky sessions salvo que uses Azure
  SignalR Service (o clientes solo WebSockets con `SkipNegotiation`).
- Usa siempre HTTPS: las conexiones WebSocket/SSE del navegador llevan el access
  token en la query string, que proxies y servidores pueden loguear.
