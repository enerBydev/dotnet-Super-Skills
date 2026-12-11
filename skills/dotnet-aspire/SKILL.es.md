---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-aspire`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Aspire

## Cuándo usarla

- Componer una app distribuida en un AppHost: proyectos, contenedores, bases de
  datos, cachés, mensajería y recursos de nube.
- Cablear dependencias con `WithReference`/`WaitFor`, o depurar el service
  discovery ("No endpoints resolved", URL incorrecta).
- Parámetros, secretos y cadenas de conexión en el AppHost.
- ServiceDefaults: OpenTelemetry, health checks y resiliencia HTTP compartidas.
- Leer logs, trazas y métricas en el dashboard de Aspire.
- Publicar/desplegar: `aspire publish`, Docker Compose, Kubernetes, Azure.

Para el host web en sí (middleware, routing, auth) carga `dotnet-aspnetcore`;
para las políticas de resiliencia detrás de ServiceDefaults carga `dotnet-core`;
para tests de la app distribuida carga `dotnet-testing`.

## Checklist

1. **AppHost**: ¿qué recursos existen y quién depende de quién? Las referencias
   son explícitas: nada se descubre implícitamente.
2. **Los nombres son contratos**: los nombres de recurso se convierten en
   variables de entorno y nombres DNS (`ConnectionStrings__{name}`,
   `services__{name}__{scheme}__0`). Renómbralos con cuidado.
3. **Parámetros y secretos**: `AddParameter("...", secret: true)` o
   `AddConnectionString`; nunca codifiques credenciales en el código del
   AppHost.
4. **ServiceDefaults**: cada servicio llama a `AddServiceDefaults()` y mapea los
   endpoints de salud con `MapDefaultEndpoints()`.
5. **Dashboard**: ¿llegan logs, trazas y métricas? ¿El recurso está sano o solo
   en ejecución?
6. **Run o deploy**: `aspire run` para el bucle interno; `aspire publish` para
   generar artefactos del destino (Compose, Kubernetes, Azure).

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/app-host.md](references/app-host.md) | Proyectos AppHost, modelo de recursos, `WithReference`, service discovery, parámetros/secretos, run frente a publish, red |
| [references/service-defaults.md](references/service-defaults.md) | Proyecto ServiceDefaults, OpenTelemetry, health checks, resiliencia HTTP, qué modificar |
| [references/integrations-deploy.md](references/integrations-deploy.md) | Integraciones de hosting/cliente, manifiesto y `aspire publish`, destinos de despliegue, dashboard y telemetría en desarrollo |

## Reglas de oro

- El AppHost es orquestación de desarrollo, no un runtime de producción.
- Prefiere `WithReference` + `WaitFor` frente a URLs codificadas y orden de
  arranque manual.
- Mantén la lógica de negocio fuera del AppHost y de ServiceDefaults.
- No inventes nombres ni versiones de paquetes: añade integraciones con
  `aspire add` y mantenlas al día con `aspire update`.
- Aspire 13.1 requiere el SDK de .NET 10 o superior: comprueba `dotnet --info`
  antes de culpar a la app.
- Los secretos viven en parámetros o user secrets, nunca en literales del
  AppHost ni en `appsettings.json` commiteado.
