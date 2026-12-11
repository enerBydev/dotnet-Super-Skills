---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-cloud`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Cloud (.NET en Azure)

## Cuándo usarla

- Desplegar una app ASP.NET Core, una API o un worker en Azure y elegir dónde
  se ejecuta: App Service, Container Apps o Functions.
- Cold starts, reglas de escalado, límites de plan y coste de hospedaje.
- Managed identity, Key Vault, App Configuration, quitar secretos de los
  archivos de configuración.
- Slots de despliegue, swaps, health checks y workflows de CI/CD.
- OpenTelemetry, Application Insights, muestreo y volumen de logs.

Para el código de authn/authz dentro de la app carga `dotnet-security`; para la
orquestación con Aspire y su dashboard carga `dotnet-aspire`; para EF Core y
acceso a datos carga `dotnet-efcore`.

## Checklist

1. **Modelo de hospedaje**: app web con slots -> App Service; contenedores,
   microservicios o escalado a cero -> Container Apps; código dirigido por
   eventos -> Functions (Flex Consumption primero).
2. **Identidad**: ¿managed identity habilitada? ¿asignada por sistema o por
   usuario? ¿rol asignado sobre el recurso destino? ¿Client ID configurado para
   la asignada por usuario?
3. **Configuración/secretos**: ¿qué es secreto, dónde vive (Key Vault, App
   Configuration), hay algo sensible commiteado en `appsettings.json` o
   `local.settings.json`? ¿Qué valores son slot settings?
4. **Observabilidad**: `APPLICATIONINSIGHTS_CONNECTION_STRING` definida,
   muestreo configurado, endpoint de salud comprobando dependencias, alertas
   sobre métricas.
5. **Coste**: SKU del plan y número de instancias, apps y slots por plan,
   scale-to-zero frente a siempre listo, ingesta de Application Insights.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/hosting-models.md](references/hosting-models.md) | App Service frente a Container Apps frente a Functions, planes, cold starts, escalado |
| [references/identity-and-secrets.md](references/identity-and-secrets.md) | DefaultAzureCredential, managed identity, Key Vault, App Configuration |
| [references/deployment-and-operations.md](references/deployment-and-operations.md) | CI/CD, slots y swaps, health checks, OpenTelemetry, coste |

## Reglas de oro

- Prefiere autenticación por token con managed identity frente a cadenas de
  conexión y claves; asigna el rol sobre el recurso destino.
- `DefaultAzureCredential` para desarrollo local, una credencial determinista
  (normalmente `ManagedIdentityCredential`) en producción.
- Nunca commitees secretos: `appsettings.json` guarda valores por defecto no
  sensibles, Key Vault o App Configuration guarda el resto.
- Despliega a un slot, caliéntalo y haz swap a producción; mantén la
  configuración específica de entorno en el slot.
- El endpoint de salud debe comprobar dependencias críticas y devolver 200 solo
  cuando la app está lista para servir.
- Muestrea trazas antes de optimizar la aplicación: las métricas nunca se
  muestrean y son la base correcta para alertas.
