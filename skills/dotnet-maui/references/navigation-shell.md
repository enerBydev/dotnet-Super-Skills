---
title: Shell navigation in .NET MAUI
skill: dotnet-maui
tech:
  - maui
  - xaml
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/maui/fundamentals/shell/
  - https://learn.microsoft.com/dotnet/maui/fundamentals/shell/navigation
  - https://learn.microsoft.com/dotnet/maui/fundamentals/shell/tabs
  - https://learn.microsoft.com/dotnet/maui/fundamentals/shell/flyout
  - https://learn.microsoft.com/dotnet/maui/fundamentals/shell/pages
  - https://learn.microsoft.com/dotnet/maui/user-interface/pages/navigationpage
license: CC-BY-4.0
---

# Shell navigation

> Distilled from Microsoft Learn (.NET MAUI docs, CC BY 4.0).

## Mental model

Shell describes the app as a hierarchy of four item types:

| Object | Meaning |
| --- | --- |
| `FlyoutItem` | One or more entries in the flyout menu. |
| `TabBar` | Bottom tab bar; using it disables the flyout. |
| `Tab` | Grouped content, rendered as a bottom or top tab. |
| `ShellContent` | A `ContentPage`, created on demand via `ContentTemplate`. |

Pages are created on demand in response to navigation when you use
`ContentTemplate="{DataTemplate views:CatsPage}"`. Setting `ShellContent.Content`
to a page instance instead creates it at startup, which can hurt startup time.

Every element in the hierarchy has a `Route`. If you don't set one, Shell
generates it at runtime, and generated routes are not guaranteed to be stable
across sessions. Set explicit routes for anything you navigate to by URI.

## Registering routes

Routes for pages that are not in the visual hierarchy (details, editors) are
registered before they are used, typically in the `AppShell` constructor:

```csharp
Routing.RegisterRoute("monkeydetails", typeof(MonkeyDetailPage));
Routing.RegisterRoute("monkeys/details", typeof(MonkeyDetailPage)); // contextual
```

- `Routing.RegisterRoute` creates *global* routes.
- Registering the same route for two different types throws `ArgumentException`.
- A duplicate route anywhere in the hierarchy also throws `ArgumentException`
  at startup.
- `Routing.UnRegisterRoute` removes a registration.

## Navigating with GoToAsync

```csharp
await Shell.Current.GoToAsync("//animals/monkeys");       // absolute
await Shell.Current.GoToAsync("monkeydetails");           // relative, pushes a page
await Shell.Current.GoToAsync("..");                      // back one page
await Shell.Current.GoToAsync("../route");                // back, then forward
await Shell.Current.GoToAsync($"..?saved={noteId}");      // back with query data
```

Rules:

- **Always `await` `GoToAsync`.** Fire-and-forget navigation races: code that
  runs after the call may execute before navigation completes, producing
  missing query parameters, a wrong `CurrentPage`, or silent failures.
- Absolute URIs start with `//` and target a route in the Shell hierarchy. In
  .NET MAUI 10 and earlier, absolute routes do not work with pages registered
  by `Routing.RegisterRoute`. In .NET 11 an absolute URI can start in the Shell
  hierarchy and continue into a registered route template.
- Relative routes only push pages that were registered with
  `Routing.RegisterRoute`, not pages declared in `AppShell`.
- Navigating to an unknown route throws `ArgumentException`.
- `//page` and `///page` are invalid for global routes (`Exception`).
- `Tab.Stack` is read-only: use `GoToAsync` (absolute route to reset, `..` to
  go back), never direct stack manipulation.

## Passing data

### Primitive query parameters

```csharp
await Shell.Current.GoToAsync($"elephantdetails?name={elephantName}");
await Shell.Current.GoToAsync($"elephantdetails?name={name}&location={location}");
```

### Object-based parameters

```csharp
// Retained for the lifetime of the page (can reappear when navigating back)
await Shell.Current.GoToAsync("beardetails", new Dictionary<string, object>
{
    { "Bear", animal }
});

// Single use: cleared after navigation
await Shell.Current.GoToAsync("beardetails", new ShellNavigationQueryParameters
{
    { "Bear", animal }
});
```

Data passed as `IDictionary<string, object>` stays in memory until the page is
removed from the stack. Clear it with `Clear()` after the page receives it if it
should not be delivered again.

### Receiving data

Two mechanisms, both usable from the page or from its `BindingContext`:

```csharp
// 1. Attribute per parameter
[QueryProperty(nameof(Bear), "Bear")]
public partial class BearDetailPage : ContentPage { ... }

// 2. One method for everything
public class MonkeyDetailViewModel : IQueryAttributable
{
    public void ApplyQueryAttributes(IDictionary<string, object> query)
        => Monkey = query["Monkey"] as Animal;
}
```

| | `[QueryProperty]` | `IQueryAttributable` |
| --- | --- | --- |
| Trim safe / Native AOT | No | Yes |
| URL decoding of string values | Automatic | Manual (`HttpUtility.UrlDecode`) |
| Multiple parameters | One attribute each | One method |

Prefer `IQueryAttributable` for apps that publish trimmed or with Native AOT.

## Route templates (.NET 11)

In .NET 11, a registered route can declare path parameters:

```csharp
Routing.RegisterRoute("trip/{tripId}", typeof(TripDetailPage));
await Shell.Current.GoToAsync("//routes/trip/SEA-204");
```

- Forms: `{name}`, `{name?}`, `{name=value}`, `{name:int}`, `{*catchAll}`,
  `prefix{name}suffix`.
- Constraints: `int`, `long`, `double`, `bool`, `guid`, `alpha` (one at most).
- Values are always delivered as `string`, URL decoded, through
  `[QueryProperty]` or `IQueryAttributable`.
- Route templates only work with absolute navigation; relative navigation to a
  template throws `ArgumentException`.
- A literal route wins over a template; a path parameter wins over a query
  parameter with the same name.

## Modal navigation

Shell: set the attached property on the page:

```xaml
<ContentPage Shell.PresentationMode="ModalAnimated">
```

`PresentationMode` values: `NotAnimated`, `Animated` (default), `Modal`,
`ModalAnimated`, `ModalNotAnimated`.

Outside Shell, or for a page-level modal stack:

```csharp
await Navigation.PushModalAsync(new DetailsPage());
await Navigation.PopModalAsync();
```

`NavigationPage` is not required for modal navigation, and `NavigationPage`
is incompatible with Shell (an exception is thrown if both are combined).
There is no modal-stack manipulation or pop-to-root: the platforms don't all
support it.

## Back button handling

- **Shell navigation bar**: set `Shell.BackButtonBehavior` on the page:

  ```xaml
  <Shell.BackButtonBehavior>
      <BackButtonBehavior Command="{Binding BackCommand}"
                          IconOverride="back.png"
                          IsEnabled="True" />
  </Shell.BackButtonBehavior>
  ```

  Properties: `Command`, `CommandParameter`, `IconOverride`, `IsEnabled`,
  `IsVisible`, `TextOverride`; .NET MAUI 11 adds `AccessibilityLabel`.
  `Command`, `CommandParameter`, `IconOverride` and `TextOverride` use
  `OneTime` binding mode, while `IsEnabled` and `IsVisible` use `OneWay`.
- **Android hardware back on a modal page**: override
  `Page.OnBackButtonPressed` and return `true` to stop the back action.
- **Intercepting navigation**: override `OnNavigating` in your `Shell`
  subclass, inspect `args.Source` (`ShellNavigationSource.Pop`, `Push`, ...)
  and call `args.Cancel()`. For an async confirmation, take
  `args.GetDeferral()` and call `token.Complete()` when done; a pending
  deferral makes the next `GoToAsync` throw `InvalidOperationException`.

## Tabs and flyout quick reference

- `TabBar` renders bottom tabs and disables the flyout. More than five tabs
  produce a **More** tab.
- Multiple `ShellContent` inside one `Tab` produce top tabs.
- `Shell.TabBarIsVisible="false"` hides the tab bar for a page; `Tab.IsVisible`
  hides an individual tab.
- Flyout: `FlyoutItem` entries; `Shell.FlyoutBehavior` is `Flyout` (default),
  `Locked` or `Disabled`. `FlyoutDisplayOptions` is `AsSingleItem` (default) or
  `AsMultipleItems`.
- Colors: `Shell.TabBarBackgroundColor`, `TabBarTitleColor`,
  `TabBarForegroundColor`, `TabBarUnselectedColor`, plus the page-level
  `Shell.BackgroundColor`, `ForegroundColor`, `TitleColor`, `DisabledColor`,
  `UnselectedColor`.

## Pitfalls

1. Not awaiting `GoToAsync`.
2. Navigating to a page that exists only in `AppShell` with a relative route.
3. Using `[QueryProperty]` in a trimmed/Native AOT build.
4. Assuming query string values are URL decoded with `IQueryAttributable`.
5. Reusing an `IDictionary<string, object>` navigation payload and getting it
   delivered again when navigating back.
6. Combining `NavigationPage` with `Shell`.

## Sources

- Microsoft Learn: [.NET MAUI Shell overview](https://learn.microsoft.com/dotnet/maui/fundamentals/shell/)
- Microsoft Learn: [.NET MAUI Shell navigation](https://learn.microsoft.com/dotnet/maui/fundamentals/shell/navigation)
- Microsoft Learn: [.NET MAUI Shell tabs](https://learn.microsoft.com/dotnet/maui/fundamentals/shell/tabs)
- Microsoft Learn: [.NET MAUI Shell flyout](https://learn.microsoft.com/dotnet/maui/fundamentals/shell/flyout)
- Microsoft Learn: [.NET MAUI Shell pages](https://learn.microsoft.com/dotnet/maui/fundamentals/shell/pages)
- Microsoft Learn: [NavigationPage](https://learn.microsoft.com/dotnet/maui/user-interface/pages/navigationpage)
