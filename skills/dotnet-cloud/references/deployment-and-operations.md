---
title: Deploying and operating .NET apps on Azure
skill: dotnet-cloud
tech:
  - azure
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/azure/app-service/deploy-github-actions
  - https://learn.microsoft.com/azure/app-service/deploy-staging-slots
  - https://learn.microsoft.com/azure/app-service/monitor-instances-health-check
  - https://learn.microsoft.com/azure/app-service/overview-hosting-plans
  - https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore
  - https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-enable
  - https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-configuration
  - https://learn.microsoft.com/azure/container-apps/scale-app
  - https://learn.microsoft.com/azure/container-apps/billing
license: CC-BY-4.0
---

# Deploying and operating .NET apps on Azure

## CI/CD with GitHub Actions

The App Service flow ([Deploy with GitHub Actions](https://learn.microsoft.com/azure/app-service/deploy-github-actions))
is: authenticate, build and publish, deploy the package.

```yaml
name: deploy
on:
  push:
    branches: [main]
permissions:
  id-token: write   # required for OIDC login
  contents: read
env:
  AZURE_WEBAPP_NAME: contoso-api
  DOTNET_VERSION: '10.0.x'
jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: azure/login@v2
        with:
          client-id: ${{ secrets.AZURE_CLIENT_ID }}
          tenant-id: ${{ secrets.AZURE_TENANT_ID }}
          subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}
      - uses: actions/setup-dotnet@v3
        with:
          dotnet-version: ${{ env.DOTNET_VERSION }}
      - run: dotnet publish -c Release -o ${{ runner.temp }}/publish
      - uses: azure/webapps-deploy@v3
        with:
          app-name: ${{ env.AZURE_WEBAPP_NAME }}
          package: ${{ runner.temp }}/publish
```

- Prefer OpenID Connect with a user-assigned identity: short-lived tokens, no
  stored password. A **publish profile** is an app-level credential and only
  works while basic authentication is enabled.
- For slots, deploy to the slot first (it is a separate live app with its own
  host name and publishing endpoint), warm it up, then swap into production.
- Manual zip deploy is the same package: `dotnet publish -c Release -o publish`,
  zip the contents, `az webapp deploy --resource-group <group> --name <app>
  --src-path app.zip --type zip`
  ([Quickstart](https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore)).

## Deployment slots and swaps

Slots (Standard tier and above) are live apps with their own host names
(`<app>-<slot>.azurewebsites.net`). Deploying to staging, warming it and swapping
into production avoids downtime and gives instant rollback: swap again
([Set up staging environments](https://learn.microsoft.com/azure/app-service/deploy-staging-slots)).

```bash
az webapp deployment slot swap --resource-group <group> --name <app> \
  --slot staging --target-slot production
```

What a swap does:

1. Applies the target slot's slot-specific settings, connection strings,
   continuous-deployment and authentication settings to the source slot.
2. Restarts and warms every instance of the source slot (HTTP request to the
   root, or the `applicationInitialization` pages from `Web.config`).
3. Only when all instances are warm, switches routing so the target slot serves
   the new app.
4. Repeats the process for the instances now in the source slot.

Use **swap with preview** when you need to validate the staged app with
production settings before completing the swap:

```bash
az webapp deployment slot swap --resource-group <group> --name <app> \
  --slot staging --target-slot production --action preview
# ... validate the staging URL ...
az webapp deployment slot swap --resource-group <group> --name <app> \
  --slot staging --target-slot production --action swap
az webapp deployment slot swap --resource-group <group> --name <app> \
  --slot staging --target-slot production --action reset   # cancel
```

**Settings that follow the swap** include app settings, connection strings and
framework/bitness settings. **Settings that stay in their slot** include
managed identities, scale settings, custom domains, TLS settings, IP
restrictions, Always On, CORS, diagnostic logs and `*_EXTENSION_VERSION`. This is
why environment-specific secrets should be marked as slot settings.

Other slot facts:

- Auto swap into production is not supported for Linux web apps or Web App for
  Containers.
- Traffic can be split by percentage (`az webapp traffic-routing set ...
  --distribution staging=15`); the `x-ms-routing-name` cookie pins a client to a
  slot for one hour.
- Slot names: site name up to 40 chars, slot up to 19, combined under 59.
- Long-running work is abandoned when the old production workers recycle after
  a swap - design for graceful shutdown.

## Health checks

Health check makes App Service ping a path on every instance every minute and
pull unhealthy instances out of the load balancer
([Monitor App Service instances](https://learn.microsoft.com/azure/app-service/monitor-instances-health-check)):

- Responses outside 200-299 count as failures; **302 redirects are not
  followed**, so an HTTP-to-HTTPS redirect makes the probe look unhealthy unless
  HTTPS Only is enabled.
- After 10 failed requests (configurable) an instance is removed; it returns
  when it answers healthy again. If it stays unhealthy for one hour it is
  replaced.
- App settings: `WEBSITE_HEALTHCHECK_MAXPINGFAILURES` (2-10, default 10) and
  `WEBSITE_HEALTHCHECK_MAXUNHEALTHYWORKERPERCENT` (1-100, default 50 - at most
  half the instances are excluded at once).
- At most one instance is replaced per hour and three per day per plan.
- It only pays off with at least two active replicas; on Free/Shared there is no
  scale out, so it is monitoring only.
- There is no default path: choose a route that checks critical dependencies
  (database, messaging) and returns 200 only when the app is ready. If the
  endpoint is protected, App Service sends `x-ms-auth-internal-token`, which you
  can validate against `WEBSITE_AUTH_ENCRYPTION_KEY`.
- Function apps need Premium or Dedicated plans for Health check.
- Changing the Health check configuration restarts the app: configure it through
  a staging slot and swap.

## Observability with OpenTelemetry and Application Insights

Send telemetry to Application Insights through the Microsoft OpenTelemetry
Distro for .NET ([Enable OpenTelemetry in Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-enable)):

```bash
dotnet add package Microsoft.OpenTelemetry
```

```csharp
using Microsoft.OpenTelemetry;

var builder = WebApplication.CreateBuilder(args);

builder.UseMicrosoftOpenTelemetry(options =>
{
    options.Exporters = ExportTarget.AzureMonitor;
});

var app = builder.Build();
app.Run();
```

- Set the connection string in the environment for production:
  `APPLICATIONINSIGHTS_CONNECTION_STRING`. The connection string is not treated
  as a secret by Microsoft, but it should not be hardcoded either.
- Set a cloud role name through resource attributes (`service.name` and
  `service.namespace`) when several services write to one Application Insights
  resource, otherwise the Application Map is misleading
  ([Configure OpenTelemetry](https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-configuration)).
- **Sampling is the cost control.** The .NET distro defaults to rate-limited
  sampling at five traces per second. For fixed-percentage sampling, clear the
  rate limit first:

```csharp
builder.UseMicrosoftOpenTelemetry(options =>
{
    options.Exporters = ExportTarget.AzureMonitor;
    options.AzureMonitor.TracesPerSecond = null;  // use the ratio instead
    options.AzureMonitor.SamplingRatio = 0.1F;    // keep ~10% of traces
});
```

- Sampling applies to traces; logs follow trace sampling by default in the .NET
  distro; metrics are never sampled. Alert on metrics, not on sampled traces.
- Container Apps writes logs to the Log Analytics workspace created with the
  environment; App Service has its own diagnostic log settings.

## Scaling and cost pitfalls

**App Service**

- You pay per VM instance in the plan, whether or not requests arrive. All
  apps and slots share the plan, and scaling the plan scales all of them
  ([App Service plans](https://learn.microsoft.com/azure/app-service/overview-hosting-plans)).
- Adding a staging slot adds app instances to the same plan. Several apps in
  one plan can save money, but only if the plan has enough resources for all
  of them; isolate resource-heavy apps or apps that must scale independently
  in their own plan.
- Free/Shared can't scale out and shouldn't run production.

**Container Apps**

- Scale to zero removes usage charges, but with min replicas above zero idle
  replicas are billed at a reduced idle rate
  ([Billing](https://learn.microsoft.com/azure/container-apps/billing)).
- Each subscription has monthly free grants (180,000 vCPU-seconds, 360,000
  GiB-seconds, 2 million HTTP requests). Requests from inside the environment
  are not billable; health probes are free.
- The Dedicated plan is billed per workload profile instance regardless of app
  usage. Don't leave a dedicated profile running for one small API.
- Cold starts with min replicas 0 are a latency decision, not only a cost one
  ([Scaling](https://learn.microsoft.com/azure/container-apps/scale-app)).

**Functions**

- The plan determines the bill: Flex Consumption pays per execution plus
  always-ready instances; Premium keeps at least one warm instance per plan;
  Dedicated pays App Service rates.
- Don't leave legacy Consumption for new apps; Flex Consumption is the
  recommended serverless plan.

**Application Insights**

- Ingestion volume is the usual surprise. Sample traces, keep metrics,
  and set a daily cap or budget alert if the data matters less than the bill.
- Offline telemetry is retried for up to 48 hours, which is about delivery,
  not cost.

## Sources

- Microsoft Learn: [Deploy by using GitHub Actions](https://learn.microsoft.com/azure/app-service/deploy-github-actions)
- Microsoft Learn: [Set up staging environments](https://learn.microsoft.com/azure/app-service/deploy-staging-slots)
- Microsoft Learn: [Monitor App Service instances](https://learn.microsoft.com/azure/app-service/monitor-instances-health-check)
- Microsoft Learn: [App Service plans](https://learn.microsoft.com/azure/app-service/overview-hosting-plans)
- Microsoft Learn: [Quickstart: Deploy an ASP.NET web app](https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore)
- Microsoft Learn: [Enable OpenTelemetry in Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-enable)
- Microsoft Learn: [Configure OpenTelemetry in Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/opentelemetry-configuration)
- Microsoft Learn: [Scaling in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/scale-app)
- Microsoft Learn: [Billing in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/billing)
