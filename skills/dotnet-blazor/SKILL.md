---
name: dotnet-blazor
description: >
  Blazor web UI: Razor components, render modes (static SSR, InteractiveServer,
  InteractiveWebAssembly, InteractiveAuto), hosting models, prerendering,
  component parameters, lifecycle, cascading values, dependency injection,
  state management, EditForm and validation. Úsala para Blazor Web App,
  componentes Razor, render mode, formularios, validación, estado, prerendering
  y circuitos de Blazor Server.
metadata:
  tech:
    - blazor
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Blazor

## When to use

- Creating or structuring a Blazor Web App, a standalone Blazor WebAssembly
  app or a Blazor Hybrid app.
- Choosing a render mode, or debugging "my button does nothing" (the component
  is statically rendered).
- Component design: parameters, event callbacks, lifecycle, cascading values,
  `@key`, disposal.
- DI lifetime problems inside components or circuits.
- Sharing state between components, or persisting it across navigation and
  prerendering.
- Forms: `EditForm`, input components, data annotations validation, antiforgery.

Load `dotnet-aspnetcore` for the surrounding web host (middleware order,
routing, authentication wiring); `dotnet-blazor` owns the component model.

## Checklist

1. **Hosting model**: Blazor Web App, standalone Blazor WebAssembly or Blazor
   Hybrid? Where must the code run (server APIs, offline, native device)?
2. **Render mode**: Static SSR, InteractiveServer, InteractiveWebAssembly or
   InteractiveAuto? Per page/component or global? Is prerendering needed?
3. **Auth**: is authorization enforced on the server? Never trust client-side
   checks in WebAssembly.
4. **State**: component-local, cascaded, a state container service, URL, or
   persisted storage? What must survive a circuit loss or prerendering?
5. **Lifetime**: is the failing service scoped to the circuit when you expected
   it scoped to the component?

## References

| File | Load when |
| --- | --- |
| [references/render-modes.md](references/render-modes.md) | Choosing a hosting model or render mode, prerendering, render-mode boundaries |
| [references/components-and-state.md](references/components-and-state.md) | Parameters, EventCallback, lifecycle, `@key`, cascading values, DI, state containers, disposal |
| [references/forms-validation.md](references/forms-validation.md) | `EditForm`, input components, data annotations, validation summary, antiforgery |

## Golden rules

- The default render mode is Static: without `@rendermode`, event handlers
  don't run.
- A child can't switch to a different interactive render mode than its parent,
  and parameters crossing the static -> interactive boundary must be
  serializable.
- Prerendering runs initialization twice for interactive components: persist
  state or disable prerendering.
- Interactive Server scoped services live for the circuit, not the component:
  use `OwningComponentBase` when the lifetime must match the component.
- Always `await` event handlers and lifecycle work: Blazor doesn't track
  `async void`.
- Unsubscribe events and dispose timers/JS references in `Dispose` or
  `DisposeAsync`.
