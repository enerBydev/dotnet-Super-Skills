---
title: Blazor forms and validation
skill: dotnet-blazor
tech:
  - blazor
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/aspnet/core/blazor/forms/
  - https://learn.microsoft.com/aspnet/core/blazor/forms/input-components
  - https://learn.microsoft.com/aspnet/core/blazor/forms/validation
license: CC-BY-4.0
---

# Forms and validation

> Distilled from the official Microsoft documentation with attribution (CC BY 4.0).

## EditForm basics

```razor
<EditForm Model="Model" OnValidSubmit="Submit" FormName="starship">
    <DataAnnotationsValidator />
    <ValidationSummary />
    <InputText @bind-Value="Model!.Id" />
    <button type="submit">Submit</button>
</EditForm>

@code {
    [SupplyParameterFromForm]
    private Starship? Model { get; set; }

    protected override void OnInitialized() => Model ??= new();
}
```

- `Model` creates an `EditContext` automatically; alternatively pass
  `EditContext` explicitly. **Never set both.**
- Always set a unique `FormName` (or `@formname` on a plain `<form>`): it is how
  the framework matches the POST to the form.
- Submission callbacks: `OnValidSubmit` (validation passed), `OnInvalidSubmit`
  (validation failed), `OnSubmit` (you control validation). Don't combine
  `OnSubmit` with the other two.
- In `OnSubmit`, call `editContext.Validate()` (or `ValidateAsync` in .NET 11)
  yourself before processing.
- On static SSR posts, receive the model with `[SupplyParameterFromForm]` and
  initialize it in `OnInitialized` (`Model ??= new()`).
- Plain HTML forms are supported: `<form method="post" @onsubmit="Submit"
  @formname="...">` plus `<AntiforgeryToken />`.

## Input components

| Component | Renders |
| --- | --- |
| `InputText` / `InputTextArea` | `<input>` / `<textarea>` |
| `InputNumber<TValue>` | `<input type="number">` (also `type="range"`) |
| `InputDate<TValue>` | `<input type="date">` |
| `InputCheckbox` | `<input type="checkbox">` |
| `InputSelect<TValue>` | `<select>` (bind an array for `multiple`) |
| `InputRadio<TValue>` / `InputRadioGroup<TValue>` | radio group |
| `InputFile` | `<input type="file">` |
| `InputHidden` | hidden input |
| `Label<TValue>` (.NET 11+) | `<label>` with the display name |

- They work inside an `EditForm` (with an `EditContext`) and, for validation, also
  outside it.
- `InputDate`/`InputNumber` turn unparseable input into validation errors and
  support nullable targets (`int?`).
- `DisplayName` controls the friendly field name used in messages;
  `ParsingErrorMessage` customizes parse errors.
- All input components accept arbitrary HTML attributes.

## Data annotations validation

```csharp
public class Starship
{
    [Required]
    [StringLength(16, ErrorMessage = "Identifier too long.")]
    public string? Id { get; set; }

    [Range(1, 100000)]
    public int MaximumAccommodation { get; set; }
}
```

- `DataAnnotationsValidator` is required: without it, model validation
  attributes do not participate in form validation.
- Display errors with `ValidationSummary` (whole form) or
  `ValidationMessage For="() => Model.Id"` (single field). `ValidationSummary
  Model="..."` restricts it to one model.
- Field validation runs after a field changes; full-form validation runs when
  `EditForm` handles the submit (`OnValidSubmit`/`OnInvalidSubmit`).
- All built-in data annotation attributes are supported **except `[Remote]`**.
  jQuery validation isn't supported in Razor components.
- `[Display(Name = "...")]`/`[DisplayName]` feed labels and messages; in .NET 11
  `DisplayName<TValue>` and `Label<TValue>` render them.
- Interactive forms: wrap the summary in `<div role="alert" aria-atomic="true">`
  so screen readers announce errors (don't put `role="alert"` on the summary
  itself).

### Static SSR and validation

- In .NET 10, forms in statically rendered components are validated on the
  server after the POST; there is no live field validation between requests.
- In .NET 11+, static SSR forms get client-side validation automatically when
  `DataAnnotationsValidator` is present; the server validates again
  authoritatively.

## Custom validation with EditContext

```razor
<EditForm EditContext="editContext" OnValidSubmit="Submit">...</EditForm>

@code {
    private EditContext editContext = default!;
    private ValidationMessageStore messages = default!;

    protected override void OnInitialized()
    {
        editContext = new(Model);
        messages = new ValidationMessageStore(editContext);
        editContext.OnValidationRequested += ValidateAll;
        editContext.OnFieldChanged += ValidateField;
    }

    private void ValidateAll(object? sender, ValidationRequestedEventArgs e)
    {
        messages.Clear();
        // add business rules...
        editContext.NotifyValidationStateChanged();
    }
}
```

- Use `OnValidationRequested` for full-form rules and `OnFieldChanged` for
  field-level rules; clear/replace messages with `ValidationMessageStore`, then
  `NotifyValidationStateChanged`.
- Changing the `EditContext` after assignment is not supported.
- .NET 11 adds async validation: `EditContext.ValidateAsync`,
  `ValidationRequestedEventArgs.AddAsyncValidator` and
  `EditContext.RegisterAsyncFieldValidator`. `Validate()` is obsolete in .NET 11
  apps and throws if a handler registers async work.
- CSS classes applied: `valid`/`invalid` (+ `modified`) on inputs,
  `validation-message` on messages, `validation-summary-errors`/`-valid` on the
  summary. Customize with `FieldCssClassProvider`
  (`editContext.SetFieldCssClassProvider(...)`).
- `editContext.IsModified(field)`, `IsValid(field)`,
  `GetValidationMessages()` read state without triggering validation.
  Subscribe to `OnValidationStateChanged` if you render other conditional
  validation UI.

## Antiforgery

- `AddRazorComponents()` registers antiforgery services.
- `EditForm` automatically renders the antiforgery token and applies
  `[RequireAntiforgeryToken]`. Plain HTML forms need `<AntiforgeryToken />`
  manually.
- Token validation runs only if `app.UseAntiforgery()` is in the pipeline, after
  `UseRouting` (and between `UseRouting`/`UseEndpoints`), and after
  `UseAuthentication`/`UseAuthorization`.
- .NET 11+: `WebApplication.CreateBuilder` also enables automatic header-based
  CSRF protection (`Sec-Fetch-Site`/`Origin`) for unsafe methods; Blazor SSR
  form posts return `400 Bad Request` for untrusted cross-origin posts.
  `UseAntiforgery` adds token validation on top; token results are authoritative.
- Never disable antiforgery (`[RequireAntiforgeryToken(required: false)]` or the
  `DisableCsrfProtection` setting) in public apps without an equivalent defense.

## Enhanced form handling

- `EditForm Enhance` or `<form data-enhance>` intercepts the POST and patches the DOM, keeping the page alive (only works with Blazor endpoints).
- Dynamic DOM changes not produced by the server may be reverted; mark such
  elements with `data-permanent`.
- Streaming rendering works for forms, but on POST only updates inside the form
  handlers stream (not `OnInitializedAsync`).

## Overposting

Statically rendered forms that bind an entity can be attacked by posting extra
properties (mass assignment). Use a dedicated view model/DTO for the form and
copy only allowed fields to the database entity.

## Pitfalls

- Forgetting `DataAnnotationsValidator`: attributes silently do nothing.
- Setting both `Model` and `EditContext`.
- Duplicate or missing `FormName`, causing the POST to bind to the wrong form or
  not at all.
- Expecting `[Remote]` or jQuery validation to work.
- Calling `Validate()` in .NET 11 when async validators are registered.
- Disabling antiforgery to "make the post work" instead of adding the token and
  the middleware in the right order.
- Binding a form directly to an entity in a public app without an overposting
  strategy.

## Sources

- Microsoft Learn: [ASP.NET Core Blazor forms overview](https://learn.microsoft.com/aspnet/core/blazor/forms/)
- Microsoft Learn: [ASP.NET Core Blazor input components](https://learn.microsoft.com/aspnet/core/blazor/forms/input-components)
- Microsoft Learn: [ASP.NET Core Blazor forms validation](https://learn.microsoft.com/aspnet/core/blazor/forms/validation)
