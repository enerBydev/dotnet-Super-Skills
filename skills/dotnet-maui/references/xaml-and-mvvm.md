---
title: XAML and MVVM in .NET MAUI
skill: dotnet-maui
tech:
  - maui
  - xaml
  - mvvm
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/maui/xaml/namespaces/
  - https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/essential-syntax
  - https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/
  - https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/data-binding-basics
  - https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/compiled-bindings
  - https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/converters
  - https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/mvvm
  - https://learn.microsoft.com/dotnet/maui/tutorials/notes-mvvm
  - https://learn.microsoft.com/dotnet/maui/user-interface/controls/timepicker
  - https://learn.microsoft.com/dotnet/maui/user-interface/styles/xaml
license: CC-BY-4.0
---

# XAML and MVVM

> Distilled from Microsoft Learn (.NET MAUI docs, CC BY 4.0).

## XAML essentials

Two namespace declarations appear on the root element:

```xaml
<ContentPage xmlns="http://schemas.microsoft.com/dotnet/2021/maui"
             xmlns:x="http://schemas.microsoft.com/winfx/2009/xaml"
             xmlns:local="clr-namespace:MyApp"
             x:Class="MyApp.MainPage">
```

- The default namespace maps unprefixed elements to .NET MAUI classes.
- `x` maps the XAML language constructs: `x:Class`, `x:DataType`, `x:Key`,
  `x:Name`, `x:TypeArguments`, `x:Arguments`, `x:FactoryMethod`, `x:Reference`,
  `x:Static`, `x:Null`.
- Custom prefixes map CLR namespaces: `clr-namespace:MyApp` or
  `clr-namespace:Controls;assembly=MyControlLibrary`.
- .NET 11: implicit `xmlns` and `xmlns:x` declarations are enabled by default.
  In .NET 10 they are preview-only (`MauiAllowImplicitXmlnsDeclaration` +
  `EnablePreviewFeatures`). Custom namespaces still need explicit declarations.

Syntax you will meet everywhere:

- **Property elements** for complex values:
  `<Label.TextColor>Aqua</Label.TextColor>`.
- **Attached properties**: `Grid.Row="1"` is defined by `Grid` but set on its
  children (in code: `Grid.SetRow(child, 1)`).
- **Content property**: the `[ContentProperty]` attribute lets you omit the
  wrapper, e.g. `ContentPage.Content` or `Label.Text`.

## BindingContext and binding modes

```xaml
<ContentPage x:DataType="local:MainViewModel">
    <ContentPage.BindingContext>
        <local:MainViewModel />
    </ContentPage.BindingContext>
    <Label Text="{Binding Title}" />
</ContentPage>
```

- A binding connects a *source* property to a *target* property. The target
  must be a `BindableProperty` (the target object derives from
  `BindableObject`); only bindable properties can be bound.
- `BindingContext` is inherited by children, so one context at the page or
  layout level serves the subtree.
- View-to-view binding: set `BindingContext="{x:Reference slider}"` and bind
  to that element's properties.
- Modes: `Default`, `OneWay`, `OneWayToSource`, `TwoWay`, `OneTime` (source to
  target only when the `BindingContext` changes).
- `StringFormat` must be wrapped in single quotes inside the markup extension:
  `{Binding Value, StringFormat='{0:F0} degrees'}`.
- Bindings do no implicit type conversion; use `StringFormat` for display or a
  value converter for real conversions.

Threading: .NET MAUI marshals `INotifyPropertyChanged.PropertyChanged`
notifications to the UI thread, so viewmodel properties can be updated from any
thread. `ObservableCollection<T>` mutations (Add/Remove/Clear) are **not**
marshaled: dispatch them to the main thread (`MainThread.BeginInvokeOnMainThread`)
or replace the whole collection so a `PropertyChanged` notification is raised.

## Compiled bindings

```xaml
<ContentPage x:DataType="viewmodels:PersonViewModel">
    <CollectionView ItemsSource="{Binding People}">
        <CollectionView.ItemTemplate>
            <DataTemplate x:DataType="models:Person">
                <Label Text="{Binding Name}" />
            </DataTemplate>
        </CollectionView.ItemTemplate>
    </CollectionView>
</ContentPage>
```

- `x:DataType` declares the type that the element and its children bind to.
  Set it at the same level as the `BindingContext`; it can be redefined (or set
  to `{x:Null}` to fall back to classic bindings) anywhere in the hierarchy.
- Every `DataTemplate` must declare its own `x:DataType`; otherwise it inherits
  the parent's type and can bind to the wrong object (`XC0024`).
- Warnings: `XC0022` (no `x:DataType`), `XC0023` (explicitly `null`),
  `XC0024` (inherited from outer scope), `XC0025` (binding with `Source` not
  compiled). Treat them as errors in CI:
  `<WarningsAsErrors>$(WarningsAsErrors);XC0022;XC0023;XC0025</WarningsAsErrors>`.
- Bindings that set `Source` are compiled only when
  `$(MauiEnableXamlCBindingWithSourceCompilation)` is `true`.
- .NET MAUI 11 compiles `RelativeSource` bindings with a resolvable
  `AncestorType`; `Self` and `TemplatedParent` remain runtime bindings.
- Never use `x:DataType="x:Object"` as an escape hatch: it silently disables
  compiled bindings for the element and all descendants.
- Performance (from the docs): a compiled binding with property-change
  notification resolves ~8x faster than a classic binding (~20x for
  `OneTime`); setting `BindingContext` is ~5x/7x faster. The gain is larger on
  mobile devices.
- Compiled bindings are **required** for Native AOT and full trimming.

## MVVM

The view (XAML) binds to a viewmodel that exposes properties and commands; the
viewmodel knows nothing about the view.

```csharp
public class ClockViewModel : INotifyPropertyChanged
{
    DateTime _dateTime;
    public DateTime DateTime
    {
        get => _dateTime;
        set
        {
            if (_dateTime == value) return;
            _dateTime = value;
            OnPropertyChanged();
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;
    void OnPropertyChanged([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
}
```

Commands replace event handlers: controls such as `Button` expose `Command`
(`ICommand`) and `CommandParameter`; `ICommand` has `Execute`, `CanExecute` and
`CanExecuteChanged`. MAUI ships `Command` and `Command<T>` (call
`ChangeCanExecute()` to refresh `CanExecute`).

### CommunityToolkit.Mvvm

The MAUI docs use the `CommunityToolkit.Mvvm` NuGet package for boilerplate-free
MVVM (`using CommunityToolkit.Mvvm.ComponentModel;` and
`using CommunityToolkit.Mvvm.Input;`):

```csharp
public partial class MyViewModel : ObservableObject
{
    [ObservableProperty]
    private TimeSpan? selectedTime;      // generates the public SelectedTime property

    [RelayCommand]
    void ClearTime() => SelectedTime = null;   // generates ClearTimeCommand
}
```

- `ObservableObject` implements `INotifyPropertyChanged` and provides
  `OnPropertyChanged()`; it is the base class for the viewmodel.
- `[ObservableProperty]` on a private field generates the public property that
  raises `PropertyChanged` (the field `selectedTime` becomes `SelectedTime`).
  The class must be `partial`.
- `[RelayCommand]` on a method generates an `ICommand` property named
  `<Method>Command` (`ClearTime` → `ClearTimeCommand`), which you then bind
  from XAML.
- For async work, `AsyncRelayCommand` wraps a `Task`-returning method (the
  tutorial uses `new AsyncRelayCommand(Save)`), so exceptions surface through
  the command instead of being lost in an `async void` handler.

## Value converters

Use a converter when a binding must transform a value (for example `int` to
`bool`, or 0..1 to 0..255):

```csharp
public class IntToBoolConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture)
        => (int)value != 0;

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture)
        => (bool)value ? 1 : 0;
}
```

```xaml
<ContentPage.Resources>
    <local:IntToBoolConverter x:Key="intToBool" />
</ContentPage.Resources>
<Button IsEnabled="{Binding Text.Length, Source={x:Reference entry1},
                    Converter={StaticResource intToBool}}" />
```

- `Convert` runs source to target (`OneWay`/`TwoWay`); `ConvertBack` runs
  target to source (`TwoWay`/`OneWayToSource`). If the converter is only used
  one way, `ConvertBack` can return `null`.
- `ConverterParameter` is of type `object`: in XAML a literal such as `255`
  arrives as a **string**, while in code it keeps its numeric type. Handle
  both (the docs' `FloatToIntConverter` does).
- Instantiate converters once in a `ResourceDictionary` and share them across
  bindings; move them to the app dictionary if several pages use them.
- The converter runs **before** `StringFormat` is applied.
- Cast defensively: a wrong input type throws at runtime.

## Resources and styles

Resources live in a `ResourceDictionary` assigned to `Resources` on the app,
a page, or a control. Scope decides availability: app-level is global,
page-level applies to the page subtree, control-level to that control.

```xaml
<ContentPage.Resources>
    <Style x:Key="labelStyle" TargetType="Label">
        <Setter Property="FontSize" Value="18" />
    </Style>
    <Style TargetType="Entry">            <!-- implicit: no x:Key -->
        <Setter Property="TextColor" Value="Blue" />
    </Style>
</ContentPage.Resources>
<Label Text="Hello" Style="{StaticResource labelStyle}" />
```

- Explicit styles require `x:Key` and `Style="{StaticResource key}"`;
  implicit styles (only `TargetType`) apply automatically to exact type
  matches, not to subclasses unless `ApplyToDerivedTypes="True"`.
- Precedence: app-level < page-level < control-level < a property set directly
  on the control.
- `Style.BasedOn` inherits from another style; an implicit style can derive
  from an explicit one, never the reverse.
- Style classes (`Class="..."`, consumed with `StyleClass="A, B"`) let one
  control combine several styles; later classes in the list win conflicts.
- Styles don't react to changes at runtime. Use `DynamicResource` for values
  that can be replaced, and (MAUI 11) `InvalidateStyle()` after mutating a
  style's setters.
- Put app-wide resources in the app dictionary, but keep page-only resources
  on their page: app-level XAML is parsed at startup.

## Pitfalls

1. Missing `x:DataType`, or a `DataTemplate` without its own `x:DataType`.
2. Binding a non-bindable property (only `BindableProperty` targets work).
3. Mutating an `ObservableCollection` from a background thread.
4. Using `StringFormat` without single quotes.
5. `x:DataType="x:Object"` to silence a warning.
6. Assuming an implicit style applies to subclasses.
7. Putting page-only styles in `App.xaml`, slowing startup.

## Sources

- Microsoft Learn: [XAML namespaces](https://learn.microsoft.com/dotnet/maui/xaml/namespaces/)
- Microsoft Learn: [Essential XAML syntax](https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/essential-syntax)
- Microsoft Learn: [Data binding](https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/)
- Microsoft Learn: [Data binding basics](https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/data-binding-basics)
- Microsoft Learn: [Compiled bindings](https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/compiled-bindings)
- Microsoft Learn: [Binding value converters](https://learn.microsoft.com/dotnet/maui/fundamentals/data-binding/converters)
- Microsoft Learn: [Data binding and MVVM](https://learn.microsoft.com/dotnet/maui/xaml/fundamentals/mvvm)
- Microsoft Learn: [Upgrade your app with MVVM concepts](https://learn.microsoft.com/dotnet/maui/tutorials/notes-mvvm)
- Microsoft Learn: [TimePicker](https://learn.microsoft.com/dotnet/maui/user-interface/controls/timepicker)
- Microsoft Learn: [Style apps using XAML](https://learn.microsoft.com/dotnet/maui/user-interface/styles/xaml)
