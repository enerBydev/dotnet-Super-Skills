---
title: Hosting models for .NET on Azure
skill: dotnet-cloud
tech:
  - azure
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/azure/app-service/overview
  - https://learn.microsoft.com/azure/app-service/overview-hosting-plans
  - https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore
  - https://learn.microsoft.com/azure/container-apps/overview
  - https://learn.microsoft.com/azure/container-apps/scale-app
  - https://learn.microsoft.com/azure/container-apps/billing
  - https://learn.microsoft.com/azure/azure-functions/functions-overview
  - https://learn.microsoft.com/azure/azure-functions/functions-scale
  - https://learn.microsoft.com/azure/azure-functions/dotnet-isolated-process-guide
license: CC-BY-4.0
---

# Hosting models for .NET on Azure

Three managed targets cover most .NET workloads: App Service, Container Apps
and Functions. All three remove server management; they differ in what you pay
for, how they scale and how much platform behavior you control.

## Quick decision table

| Workload shape | Start with | Why |
| --- | --- | --- |
| ASP.NET Core web app or API, predictable traffic, need deployment slots, custom domain and TLS | App Service | Plan-based hosting with slots, health check, Windows or Linux |
| Containerized API or microservices, spiky traffic, scale to zero, event-driven workers | Container Apps | Serverless containers, KEDA rules, revisions |
| Queue, blob, timer or small HTTP handlers, event-driven glue | Functions | Triggers and bindings, per-execution billing |
| Functions that need a custom container image or GPU next to other services | Functions on Container Apps | The Functions programming model hosted as a container |

## App Service

App Service runs web apps, mobile back ends and REST APIs. It supports .NET,
Java (Java SE, Tomcat, JBoss), Node.js, Python and PHP on Windows or Linux, as
code or as a custom container ([App Service overview](https://learn.microsoft.com/azure/app-service/overview)).

**The plan is the unit of compute.** Every app runs in an App Service plan
that fixes the OS, region, number of VM instances, VM size and pricing tier.
Apps *and* deployment slots in the same plan share those VM instances, so
scaling the plan affects all of them, and CPU spent by backups, WebJobs or
diagnostic logs also comes out of the same capacity
([App Service plans](https://learn.microsoft.com/azure/app-service/overview-hosting-plans)).

| Tier family | Compute | Notable limits |
| --- | --- | --- |
| Free, Shared | Shared VM with a CPU quota per app | No scale out |
| Basic, Standard, Premium, PremiumV2/V3/V4 | Dedicated VMs for your plan | Slots from Standard up |
| IsolatedV2 | Dedicated VMs on a dedicated virtual network | Network isolation on top of compute isolation |

Practical consequences:

- Deployment slots require **Standard, Premium or Isolated**. A slot is a live
  app with its own host name and it consumes the same plan capacity; slots are
  not charged separately but they are not free compute either.
- A .NET app is just a runtime stack on the app: for example a Linux plan with
  `--runtime "DOTNETCORE:10.0"` and a `P0v3` SKU
  ([Quickstart: Deploy an ASP.NET web app](https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore)).
- Deployment is package-based: `dotnet publish --configuration Release --output publish`,
  zip the *contents* of `publish`, then
  `az webapp deploy --resource-group <group> --name <app> --src-path app.zip --type zip`.
  The same page also shows GitHub Actions deployment.
- There is no scale-to-zero billing in App Service: the plan's VMs are billed
  while they exist, so an idle app costs the same as a busy one at the same
  instance count. Scale out adds instances (with warm-up time); scale up changes
  the SKU.

## Container Apps

Azure Container Apps is a serverless container platform: you bring an image and
it manages the underlying infrastructure, ingress and scaling
([Container Apps overview](https://learn.microsoft.com/azure/container-apps/overview)).
It fits APIs, background jobs, event-driven processing and microservices.

What you get without managing Kubernetes:

- HTTPS or TCP ingress, internal ingress with DNS-based service discovery.
- Revisions: an immutable snapshot per change; split traffic between revisions
  for blue/green or A/B testing.
- Jobs for on-demand, scheduled or event-driven work.
- Dapr integration and KEDA-based autoscaling.
- Containers from any registry, including Azure Container Registry.

### Scaling and cold start

Scaling is declarative: limits (min/max replicas), rules (HTTP, TCP, or custom
KEDA scalers such as CPU, memory, Service Bus, Event Hubs, Kafka, Redis) and
behavior. From [Scaling in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/scale-app):

| Setting | Default | Range |
| --- | --- | --- |
| Minimum replicas | 0 | 0 to 1,000 |
| Maximum replicas | 10 | 1 to 1,000 |
| HTTP `concurrentRequests` | 10 | 1 or more |

- With min replicas 0 the revision scales to zero when idle: requests may have
  higher latency at startup (cold start). Set minimum replicas to 1 or more to
  keep an instance warm; without ingress and without a scale rule, a min of 0
  means the app has no way to start back up.
- Scaling behavior defaults: polling 30 s, cool-down 300 s, scale-down
  stabilization 300 s, scale-up step 1, 4, 8, 16, 32... up to the maximum.
- A revision is immutable. Changing scale rules creates a new revision.

**.NET on Container Apps:** data protection must be enabled for all .NET apps
on Container Apps. Containers are ephemeral and multiple replicas run in
parallel, so persist the key ring outside the container (see
`dotnet-security/references/secrets-data-protection.md`).

### Billing

From [Billing in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/billing):

- Consumption plan: vCPU-seconds, GiB-seconds and external HTTP requests. Each
  subscription gets monthly free grants (180,000 vCPU-seconds, 360,000
  GiB-seconds and 2 million HTTP requests); health probe requests are not
  billable.
- Scaled to zero: no resource consumption charges. With min replicas above
  zero, idle replicas are billed at a reduced idle rate.
- Dedicated plan: billed per workload profile instance, not per app.

### Deploying

`az containerapp up` creates the environment, a Log Analytics workspace and the
container app from an image in one command ([Quickstart](https://learn.microsoft.com/azure/container-apps/get-started)).
Keep image names lowercase.

## Functions

Azure Functions is serverless, event-driven code: a trigger starts a function
and bindings move data in and out (queues, blobs, Event Hubs, HTTP, timers,
Durable Functions workflows). See
[Azure Functions overview](https://learn.microsoft.com/azure/azure-functions/functions-overview).

### The .NET model: isolated worker

For .NET, the isolated worker model is the supported direction: your function
code runs in a separate process from the Functions host, with standard .NET DI,
middleware and full control of `Program.cs`. Benefits include fewer assembly
conflicts and .NET version flexibility
([Guide for running C# Azure Functions in an isolated worker process](https://learn.microsoft.com/azure/azure-functions/dotnet-isolated-process-guide)).

- Project shape: a normal .NET console project plus `host.json`,
  `local.settings.json`, `Program.cs` and function classes.
- Build SDK: `Azure.Functions.Sdk` (1.0.0 or later for .NET 10, 1.0.1 or later
  for .NET 11) and an explicit `Microsoft.Azure.Functions.Worker` package
  reference.
- In-process support ends on 2026-11-10; .NET 11 is only supported in the
  isolated worker model.

### Hosting plans and cold starts

The plan decides scaling, networking, timeouts and price. From
[Azure Functions scale and hosting](https://learn.microsoft.com/azure/azure-functions/functions-scale):

| Plan | Scale / max instances | Cold start behavior |
| --- | --- | --- |
| Flex Consumption (recommended) | Fast event-driven, per-function scaling, up to 1,000 | Improved cold start; optional always-ready instances |
| Premium | Event-driven, prewarmed workers; 100 Windows, 20-100 Linux | Always-ready instances to avoid cold starts |
| Dedicated (App Service plan) | Manual or autoscale; 10-30, 100 with ASE | Host can run continuously, so cold start isn't really an issue |
| Container Apps | Event-driven; default 10, up to 1,000 | Depends on min replicas; zero means startup latency |
| Consumption (legacy) | Event-driven; 200 Windows, 100 Linux | Scales to zero, some prewarm optimization |

Other facts worth remembering:

- The Flex Consumption plan is the recommended serverless option for new apps;
  the Consumption plan is legacy and Windows-only for new apps.
- .NET 10 or later can't run on Linux in the Consumption plan: use Flex
  Consumption.
- An HTTP-triggered function has a hard 230-second response limit regardless of
  the configured `functionTimeout`, because of the Azure Load Balancer idle
  timeout. For longer work, return quickly and continue asynchronously or use
  Durable Functions.
- Flex Consumption is Linux-only; the Premium plan supports Linux containers.

## Choosing between them in practice

1. **Is it a long-running web app or API with stable traffic?** App Service,
   especially if you need slots, Windows-only dependencies or an existing plan.
2. **Is it a container or a set of services that should scale independently,
   including to zero?** Container Apps.
3. **Is the code a short reaction to an event (message, blob, timer, HTTP
   webhook)?** Functions on Flex Consumption.
4. **Do Functions need a custom image, GPU or co-location with other
   microservices?** Functions hosted on Container Apps.

## Pitfalls

- Putting many apps in one App Service plan couples their scaling and resource
  contention; isolate resource-heavy apps in their own plan.
- Slots share the plan: a staging slot doubles the app instances the plan must
  carry.
- Container Apps with min replicas 0 trades money for latency; measure the cold
  start before shipping a latency-sensitive API.
- .NET on Container Apps without persisted data protection keys breaks auth
  cookies and antiforgery tokens on every restart or replica.
- Functions on Linux Consumption can't run .NET 10/11.

## Sources

- Microsoft Learn: [App Service overview](https://learn.microsoft.com/azure/app-service/overview)
- Microsoft Learn: [App Service plans](https://learn.microsoft.com/azure/app-service/overview-hosting-plans)
- Microsoft Learn: [Quickstart: Deploy an ASP.NET web app](https://learn.microsoft.com/azure/app-service/quickstart-dotnetcore)
- Microsoft Learn: [Azure Container Apps overview](https://learn.microsoft.com/azure/container-apps/overview)
- Microsoft Learn: [Scaling in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/scale-app)
- Microsoft Learn: [Billing in Azure Container Apps](https://learn.microsoft.com/azure/container-apps/billing)
- Microsoft Learn: [Azure Functions overview](https://learn.microsoft.com/azure/azure-functions/functions-overview)
- Microsoft Learn: [Azure Functions scale and hosting](https://learn.microsoft.com/azure/azure-functions/functions-scale)
- Microsoft Learn: [.NET isolated worker guide](https://learn.microsoft.com/azure/azure-functions/dotnet-isolated-process-guide)
