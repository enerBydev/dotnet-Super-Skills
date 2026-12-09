---
title: Blazor components, state and lifetime
skill: dotnet-blazor
tech:
  - blazor
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/blazor/components/
  - https://learn.microsoft.com/aspnet/core/blazor/components/lifecycle
  - https://learn.microsoft.com/aspnet/core/blazor/components/event-handling
  - https://learn.microsoft.com/aspnet/core/blazor/components/data-binding
  - https://learn.microsoft.com/aspnet/core/blazor/components/element-component-model-relationships
  - https://learn.microsoft.com/aspnet/core/blazor/components/cascading-values-and-parameters
  - https://learn.microsoft.com/aspnet/core/blazor/dependency-injection
  - https://learn.microsoft.com/aspnet/core/blazor/state-management/
  - https://learn.microsoft.com/aspnet/core/blazor/components/component-disposal
license: CC-BY-4.0
---

# Components, state and lifetime

> Distilled from the official Microsoft documentation with attribution (CC BY 4.0).

## Parameters

```razor
@code {
    [Parameter]
    public string Title { get; set; } = "Default";

    [Parameter, EditorRequired]
    public PanelBody Body { get; set; } = new();

    [Parameter]
    public RenderFragment? ChildContent { get; set; }
}
```

- Parameters are public properties marked `[Parameter]`, set by the parent in
  markup or by route parameters.
- `[EditorRequired]` gives a design-time/build warning, not a runtime guarantee.
- Don't use `required` or `init` on parameters: components are instantiated and
  assigned by reflection.
- Don't write to your own parameters after the first render; that breaks the
  parent's change detection. Derive values or use a local field instead.
- Keep parameters as auto-properties: logic in `get`/`set` can cause infinite
  render loops.
- Child content uses the `ChildContent` `RenderFragment` convention.

## Events and EventCallback

```razor
<button @onclick="UpdateHeading">Update</button>

@code {
    private void UpdateHeading() => heading = $"New ({DateTime.Now})";
}
```

- `@on{EVENT}` binds a delegate; async handlers must return `Task`/`ValueTask`
  (`async void` is not tracked and can crash the app).
- Event handlers automatically trigger a rerender; no `StateHasChanged` needed.
- `@on{EVENT}:preventDefault` and `@on{EVENT}:stopPropagation` control browser
  behavior (stopPropagation is scoped to Blazor, not the HTML DOM).
- Expose child events as `EventCallback`/`EventCallback<T>` parameters and
  `await Callback.InvokeAsync(value)`; prefer the strongly typed version.
- EventCallback invokes `StateHasChanged` on the parent automatically.

## Binding

```razor
<input @bind="text" />                       @* onchange *@
<input @bind="text" @bind:event="oninput" />  @* per keystroke *@
<input @bind="text" @bind:after="SearchAsync" />
<input @bind:get="text" @bind:set="HandleChange" />

<Child @bind-Year="year" />                   @* requires Year + YearChanged *@
<Child @bind-Year:get="year" @bind-Year:set="SetYear" />
```

- Two-way binding to a component parameter requires the convention
  `{PARAMETER}Changed` (an `EventCallback<T>`).
- Prefer `:get`/`:set` over manual event handlers for true two-way binding:
  a handler alone can't write the value back to the element.
- Unparsable values revert to the previous value on the bind event; bind to a
  nullable type or use an input component with validation instead.
- Bindings are case-sensitive (`@bind`, not `@Bind`).

## Lifecycle

Order: `SetParametersAsync` -> `OnInitialized{Async}` -> `OnParametersSet{Async}`
-> render -> `OnAfterRender{Async}`.

| Method | Use for |
| --- | --- |
| `OnInitialized{Async}` | One-time initialization; doesn't react to parameter changes |
| `OnParametersSet{Async}` | React to new/changed parameters (runs even when values are unchanged) |
| `OnAfterRender{Async}` | DOM-dependent work: JS interop, element references, `firstRender` flag |
| `StateHasChanged` | Request a rerender after external state changes |

- Async lifecycle methods returning an incomplete task are awaited and then the
  component rerenders. Keep the component renderable while awaiting (show a
  loading state; guard for `null`).
- `OnAfterRender{Async}` is not called during prerendering/static SSR. Don't
  schedule an extra render from it: the framework doesn't rerender after its
  returned task completes.
- If a component is prerendered, `OnInitialized{Async}` executes twice.
- `SetParametersAsync` can read `ParameterView` directly; normally call
  `await base.SetParametersAsync(parameters)`.

## `@key`

`@key` tells the diffing algorithm to preserve an element or component based on
a value when a collection changes:

```razor
@foreach (var person in people)
{
    <Details @key="person" Data="@person.Data" />
}
```

- Without it, inserting at the start of a list shifts state (focus, input
  values) to the wrong item; with it, instances follow their model object.
- Keys are scoped to siblings within the same parent, not globally.
- Use it on the outermost element of the looped item, not deep inside a wrapper
  that is recreated each iteration.
- It has a small performance cost: use it when identity preservation matters
  (lists that change, stateful components), not everywhere.
- Use unique values: model instances or stable ids (`int`, `string`, `Guid`).
  Duplicate keys in the same scope throw.

## Cascading values

```razor
<CascadingValue Value="theme" IsFixed="true">
    <Child />
</CascadingValue>

@code {
    [CascadingParameter] private ThemeInfo? Theme { get; set; }
    [CascadingParameter(Name = "AlphaGroup")] private Dalek? Dalek { get; set; }
}
```

- Values flow by type down the subtree without passing attributes at each level.
- Use `Name` to cascade several values of the same type.
- `IsFixed="true"` avoids subscription overhead when the value never changes.
- Root-level values: `builder.Services.AddCascadingValue(sp => new ThemeInfo())`
  (available app-wide, including interactive components) or
  `CascadingValueSource<T>` with `NotifyChangedAsync` for update notifications.
- Cascading parameters don't cross render mode boundaries; prefer root-level
  cascading values for interactive components in Blazor Web Apps.

## Dependency injection and scopes

```razor
@inject NavigationManager Navigation

@code {
    [Inject] private IMyService Service { get; set; } = default!;
}
```

- `@inject` (property injection) in `.razor`; `[Inject]` for code-behind/base
  classes; constructor injection in `.razor.cs` partial classes.
- Keyed services: `[Inject(Key = "my-service")]`.
- Client-side scoped services behave as singletons (no DI scope concept).
- Server-side scoped services live for the **circuit**, not for one HTTP request
  or one component. Two components in the same circuit share them.
- Don't inject a scoped service into a singleton (captive dependency): pass it as
  a method argument or register the consumer as scoped.
- Disposable transients are held by the container for the circuit/app lifetime:
  avoid them, or control them with `OwningComponentBase` /
  `OwningComponentBase<TService>`, whose `ScopedServices` provider is disposed
  with the component.

## State management

| Scope | Approach |
| --- | --- |
| Parent -> child | Parameters |
| Child -> parent | EventCallback / `{PARAM}Changed` binding |
| Ancestor -> descendants | Cascading values |
| App-wide | In-memory state container service (singleton client, scoped server) |
| Survive reload/navigation | URL (query string/route), `localStorage`/`sessionStorage` |
| Survive prerender -> interactive | `PersistentComponentState` / `[PersistentState]` |

```csharp
public class StateContainer
{
    private string? savedString;
    public string Property
    {
        get => savedString ?? string.Empty;
        set { savedString = value; OnChange?.Invoke(); }
    }
    public event Action? OnChange;
}
```

Subscribe in `OnInitialized` (`container.OnChange += StateHasChanged`) and
unsubscribe in `Dispose`. If state changes come from outside Blazor's
synchronization context (timer, background service), call `InvokeAsync` before
`StateHasChanged`, otherwise you get "The current thread is not associated with
the Dispatcher".

## Disposal

```razor
@implements IDisposable

@code {
    public void Dispose()
    {
        timer?.Dispose();
        container.OnChange -= StateHasChanged;
    }
}
```

- Implement `IDisposable` for sync cleanup, `IAsyncDisposable` for async; if
  both exist only the async one runs.
- Always unsubscribe from .NET events when the event source outlives the
  component (state containers, `EditContext`, timers).
- Dispose JS interop references (`IJSObjectReference`, `DotNetObjectReference`)
  to avoid leaks.
- Don't rely on exact disposal timing (it can race with awaited work), and don't
  call `StateHasChanged` in `Dispose`.
- Cancel background work with a `CancellationTokenSource` cancelled on disposal.

## Pitfalls

- Mutating a component parameter from the child instead of using a local field.
- Using the loop variable directly in a lambda (`for` loop) instead of a local
  copy.
- Forgetting `@key` in editable lists.
- Subscribing to events without unsubscribing: memory leak and ghost rerenders.
- Assuming a scoped service is per component instead of per circuit.

## Sources

- Microsoft Learn: [ASP.NET Core Razor components](https://learn.microsoft.com/aspnet/core/blazor/components/)
- Microsoft Learn: [ASP.NET Core Razor component lifecycle](https://learn.microsoft.com/aspnet/core/blazor/components/lifecycle)
- Microsoft Learn: [ASP.NET Core Blazor event handling](https://learn.microsoft.com/aspnet/core/blazor/components/event-handling)
- Microsoft Learn: [ASP.NET Core Blazor data binding](https://learn.microsoft.com/aspnet/core/blazor/components/data-binding)
- Microsoft Learn: [Retain element, component, and model relationships](https://learn.microsoft.com/aspnet/core/blazor/components/element-component-model-relationships)
- Microsoft Learn: [ASP.NET Core Blazor cascading values and parameters](https://learn.microsoft.com/aspnet/core/blazor/components/cascading-values-and-parameters)
- Microsoft Learn: [ASP.NET Core Blazor dependency injection](https://learn.microsoft.com/aspnet/core/blazor/dependency-injection)
- Microsoft Learn: [ASP.NET Core Blazor state management overview](https://learn.microsoft.com/aspnet/core/blazor/state-management/)
- Microsoft Learn: [ASP.NET Core Razor component disposal](https://learn.microsoft.com/aspnet/core/blazor/components/component-disposal)
