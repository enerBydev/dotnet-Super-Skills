---
title: Blazor hosting models and render modes
skill: dotnet-blazor
tech:
  - blazor
  - aspnetcore
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/blazor/hosting-models
  - https://learn.microsoft.com/aspnet/core/blazor/components/render-modes
  - https://learn.microsoft.com/aspnet/core/blazor/components/prerender
license: CC-BY-4.0
---

# Hosting models and render modes

> Distilled from the official Microsoft documentation with attribution (CC BY 4.0).

## Hosting models: where the code runs

All hosting models share the same Razor component programming model; only the
location of execution changes.

| Model | Runs in | Strengths | Limits |
| --- | --- | --- | --- |
| Blazor Server | ASP.NET Core server | Full .NET API, small payload, fast first load, code stays private on the server | Network hop per interaction, no offline, circuits consume server memory |
| Blazor WebAssembly (Wasm) | Browser on a WebAssembly .NET runtime | Offline/PWA, static hosting or CDN, work offloaded to clients | Browser-limited APIs, larger download, code is inspectable and tamperable |
| Blazor Hybrid | Native app (MAUI, WPF, WinForms) rendering to a WebView | Full native device access, near-native speed, component reuse | One native app per platform, install/update friction |

- **Blazor Server**: components execute in the ASP.NET Core app. UI updates,
  events and JS calls travel over a SignalR connection (WebSockets). The
  per-client server state is a *circuit*; it tolerates short disconnects and is
  released on graceful termination. Each tab/window is a separate circuit with
  its own component state.
- **Blazor WebAssembly**: the runtime, components and dependencies download to
  the browser and run on the browser UI thread. A *standalone* WebAssembly app
  has no server-side rendering and can be served as static files.
- **Blazor Hybrid**: components run directly in the native app process and
  render HTML into an embedded WebView through a local interop channel.
- For Blazor Web Apps, the *render mode* (next section) selects the hosting
  model per component; the "hosting model" framing is most useful for
  standalone WebAssembly, Hybrid and pre-.NET 8 Blazor Server apps.

## Render modes in a Blazor Web App

Every component adopts a render mode that decides **where** it renders and
**whether it is interactive**:

| Name | Description | Render location | Interactive |
| --- | --- | --- | --- |
| Static Server (static SSR) | Static server-side rendering | Server | No |
| Interactive Server | Interactive SSR using Blazor Server | Server | Yes |
| Interactive WebAssembly | Client-side rendering (CSR) using Blazor WebAssembly | Client | Yes |
| Interactive Auto | Interactive Server first, then CSR on later visits once the bundle is cached | Server, then client | Yes |

- The **default render mode is Static**. Event handlers don't run without an
  interactive mode.
- **InteractiveAuto** never switches a component already on the page: it decides
  once per component and keeps that runtime. It prefers the mode already used by
  other interactive components on the page to avoid a second runtime that
  doesn't share state.
- WebAssembly and Auto components must be built from the `.Client` project so
  they are included in the downloaded bundle.

## Enabling interactive render modes

```csharp
// Program.cs - services
builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddInteractiveWebAssemblyComponents();

// Program.cs - endpoints
app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode()
    .AddInteractiveWebAssemblyRenderMode();
```

Add only what the app uses: server components need
`AddInteractiveServerComponents`/`AddInteractiveServerRenderMode`, WebAssembly
components need the WebAssembly pair, and Auto needs both.

## Applying a render mode

```razor
@* Per component instance (directive attribute, any instance) *@
<Dialog @rendermode="InteractiveServer" />

@* Per component definition / page (directive, must be a static instance) *@
@page "/reports"
@rendermode InteractiveServer

@* Entire app: set it where Routes is used, not on the App root component *@
<Routes @rendermode="InteractiveServer" />
<HeadOutlet @rendermode="InteractiveServer" />
```

- Templates add `@using static Microsoft.AspNetCore.Components.Web.RenderMode`
  so `InteractiveServer` etc. are available without the `RenderMode.` prefix.
- A render mode can also come from a field or property
  (`<Routes @rendermode="PageRenderMode" />`).
- Making the root `App` component interactive isn't supported; the highest-level
  interactive component controls the app.
- Global interactivity in the template: `-ai|--all-interactive` (CLI) or the
  "Global" interactivity option (Visual Studio).

## Propagation and boundaries

Rules that explain most runtime errors:

1. Render modes propagate down the hierarchy; components inherit the parent's
   mode unless they declare one.
2. Siblings can use different interactive modes, but a child **can't switch to
   a different interactive mode** than its parent (a Server component can't
   contain a WebAssembly component).
3. Parameters passed from a **Static parent to an interactive child must be
   JSON serializable**. `RenderFragment`/child content is not: passing it throws
   `InvalidOperationException`. Wrap the child in an intermediate component that
   doesn't expose those parameters.
4. **Cascading parameters don't cross render mode boundaries.** Use root-level
   cascading values (registered in DI) or `PersistentComponentState` instead.

## Prerendering

Interactive render modes prerender by default: the server returns static HTML
first, then the interactive runtime takes over.

- `OnAfterRender{Async}` is **not called during prerendering** (no live DOM).
  JS interop belongs there, not in initialization.
- `OnInitialized{Async}` runs **twice** for prerendered interactive components
  (once during prerender, once after the circuit/bundle starts). Avoid duplicate
  database calls with `PersistentComponentState`/`[PersistentState]`.
- Disable prerendering per instance or definition with
  `new InteractiveServerRenderMode(prerender: false)` (same for WebAssembly,
  Auto), or app-wide on the `Routes`/`HeadOutlet` render modes. Only the
  top-level render mode controls it: a parent's setting overrides children.
- During prerendering, client-only services aren't registered on the server.
  Register them server-side, make them optional, abstract them, or disable
  prerendering for that component.
- `[StreamRendering]` lets static SSR/prerendered content stream while a long
  `OnInitializedAsync` runs.

## Static SSR pages inside an interactive app

Pages that need the HTTP request/response cycle (cookies, writes) can opt out of
interactive routing:

```razor
@attribute [ExcludeFromInteractiveRouting]
```

Navigation to such a page does a full-page reload. In `App.razor`, pick the
render mode from the request:

```razor
<Routes @rendermode="@PageRenderMode" />

@code {
    [CascadingParameter]
    private HttpContext HttpContext { get; set; } = default!;

    private IComponentRenderMode? PageRenderMode =>
        HttpContext.AcceptsInteractiveRouting() ? InteractiveServer : null;
}
```

## Detect location and interactivity at runtime

`ComponentBase` exposes `RendererInfo.Name` (`Static`, `Server`,
`WebAssembly`, `WebView`), `RendererInfo.IsInteractive` and
`AssignedRenderMode` (`null` for static SSR). Use them to disable a button or
form while prerendering, or to emit a plain HTML form when no interactivity is
available.

## When to choose what

| Requirement | Choose |
| --- | --- |
| Content, SEO, simple GET/POST forms, no interactivity | Static SSR |
| Rich interactivity, server data/APIs, full .NET API, small payload | Interactive Server |
| Offline, static hosting/CDN, client CPU, works if the server is down | WebAssembly (standalone or Interactive WebAssembly) |
| Both worlds, accept the first visit on the server | Interactive Auto |
| Native device capabilities | Blazor Hybrid |

Trade-offs to state explicitly: Server adds latency per interaction and scales
with circuits; WebAssembly has a bigger payload and exposes code to the client;
Hybrid needs per-platform packaging.

## Pitfalls

- Applying `@rendermode` to a child when the parent is static: only the parent's
  boundary matters for serialization; the child can still be interactive, but
  its parameters must be serializable.
- Expecting `OnInitializedAsync` to run once: it runs twice when prerendering.
- Calling JS interop before `OnAfterRender`.
- Injecting a WebAssembly-only service in a component that is prerendered on
  the server.
- Assuming a scoped service in Interactive Server lives as long as the
  component: it lives as long as the circuit.

## Sources

- Microsoft Learn: [ASP.NET Core Blazor hosting models](https://learn.microsoft.com/aspnet/core/blazor/hosting-models)
- Microsoft Learn: [ASP.NET Core Blazor render modes](https://learn.microsoft.com/aspnet/core/blazor/components/render-modes)
- Microsoft Learn: [Prerender ASP.NET Core Razor components](https://learn.microsoft.com/aspnet/core/blazor/components/prerender)
