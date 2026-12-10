---
name: dotnet-cloud
description: >
  Azure hosting and operations for .NET apps: choosing App Service, Container
  Apps or Functions, cold starts and scaling, managed identity, Key Vault and
  App Configuration secrets, deployment slots, health checks, CI/CD,
  OpenTelemetry and Application Insights, cost pitfalls. Úsala para desplegar
  en Azure, elegir modelo de hosting, identidad administrada, secretos,
  configuración, observabilidad, escalado, cold start y costes.
metadata:
  tech:
    - azure
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Cloud (.NET on Azure)

## When to use

- Deploying an ASP.NET Core app, API or worker to Azure and choosing where it
  runs: App Service, Container Apps or Functions.
- Cold starts, scale rules, plan limits and hosting cost.
- Managed identity, Key Vault, App Configuration, removing secrets from
  settings files.
- Deployment slots, swaps, health checks and CI/CD workflows.
- OpenTelemetry, Application Insights, sampling and log volume.

For authn/authz code inside the app load `dotnet-security`; for Aspire
orchestration and its dashboard load `dotnet-aspire`; for EF Core and
database access load `dotnet-efcore`.

## Checklist

1. **Hosting model**: web app with slots -> App Service; containers,
   microservices or scale to zero -> Container Apps; event-driven code ->
   Functions (Flex Consumption first).
2. **Identity**: managed identity enabled? system- or user-assigned? Role
   assignment granted on the target resource? Client ID configured for
   user-assigned?
3. **Config/secrets**: what is secret, where does it live (Key Vault, App
   Configuration), is anything sensitive committed in `appsettings.json` or
   `local.settings.json`? Which values are slot settings?
4. **Observability**: `APPLICATIONINSIGHTS_CONNECTION_STRING` set, sampling
   configured, health endpoint checking dependencies, alerts on metrics.
5. **Cost**: plan SKU and instance count, apps and slots per plan,
   scale-to-zero vs always-ready, Application Insights ingestion.

## References

| File | Load when |
| --- | --- |
| [references/hosting-models.md](references/hosting-models.md) | App Service vs Container Apps vs Functions, plans, cold starts, scaling |
| [references/identity-and-secrets.md](references/identity-and-secrets.md) | DefaultAzureCredential, managed identity, Key Vault, App Configuration |
| [references/deployment-and-operations.md](references/deployment-and-operations.md) | CI/CD, slots and swaps, health checks, OpenTelemetry, cost |

## Golden rules

- Prefer token-based authentication with a managed identity over connection
  strings and keys; assign the role on the target resource.
- `DefaultAzureCredential` for local development, a deterministic credential
  (usually `ManagedIdentityCredential`) in production.
- Never commit secrets: `appsettings.json` holds non-sensitive defaults, Key
  Vault or App Configuration holds the rest.
- Deploy to a slot, warm it up and swap into production; keep
  environment-specific settings slot-specific.
- The health endpoint must check critical dependencies and return 200 only
  when the app is ready to serve.
- Sample traces before optimizing the application: metrics are never sampled
  and are the right base for alerts.
