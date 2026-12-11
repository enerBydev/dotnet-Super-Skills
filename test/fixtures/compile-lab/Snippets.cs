// Representative C# snippets extracted from the skills, compiled by
// tools/compile-eval.mjs against net8.0 (local SDK) and net10.0 (Docker).
// Keep every snippet self-contained: no host, no database, no network.
using System.Runtime.CompilerServices;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
#if EFCORE
using Microsoft.EntityFrameworkCore;
#endif

namespace CompileLab;

// --- dotnet-core/references/async-await.md: cancellation, no blocking ---
public static class AsyncSnippets
{
    public static async Task<string> FetchAsync(HttpClient client, string url, CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(5));
        using var response = await client.GetAsync(url, cts.Token);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadAsStringAsync(cts.Token);
    }

    public static async Task<int> FetchAllAsync(HttpClient client, IEnumerable<string> urls, CancellationToken ct)
    {
        Task<string>[] tasks = urls.Select(url => client.GetStringAsync(url, ct)).ToArray();
        string[] results = await Task.WhenAll(tasks);
        return results.Sum(result => result.Length);
    }
}

// --- dotnet-core/references/async-await.md: streaming with [EnumeratorCancellation] ---
public static class StreamSnippets
{
    public static async IAsyncEnumerable<int> PagesAsync(int pageSize, [EnumeratorCancellation] CancellationToken ct = default)
    {
        for (int page = 0; page < 3; page++)
        {
            await Task.Delay(1, ct);
            foreach (int item in Enumerable.Range(page * pageSize, pageSize))
            {
                yield return item;
            }
        }
    }

    public static async Task<int> ConsumeAsync(CancellationToken ct)
    {
        int count = 0;
        await foreach (int item in PagesAsync(10, ct).WithCancellation(ct))
        {
            count += item;
        }
        return count;
    }
}

// --- dotnet-core/references/spans-and-memory.md: stackalloc and slicing ---
public static class SpanSnippets
{
    public static int Checksum(string text)
    {
        const int MaxStack = 256;
        Span<byte> buffer = text.Length <= MaxStack ? stackalloc byte[text.Length] : new byte[text.Length];
        Encoding.UTF8.GetBytes(text, buffer);
        int total = 0;
        foreach (byte b in buffer)
        {
            total += b;
        }
        return total;
    }

    public static int CountValueChars(ReadOnlySpan<char> line)
    {
        int separator = line.IndexOf('=');
        if (separator < 0)
        {
            return line.Length;
        }
        ReadOnlySpan<char> key = line[..separator];
        ReadOnlySpan<char> value = line[(separator + 1)..];
        return key.Length + value.Trim().Length;
    }
}

// --- dotnet-core/references/csharp-language-features.md: records and patterns ---
public sealed record Money(decimal Amount, string Currency)
{
    public bool IsZero => Amount == 0;
}

public static class PatternSnippets
{
    public static string Describe(object? value) => value switch
    {
        null => "null",
        int n when n < 0 => $"negative int {n}",
        int n => $"int {n}",
        Money { Currency: "EUR", Amount: > 1000 } money => $"large EUR amount {money.Amount}",
        Money money => $"{money.Amount} {money.Currency}",
        string { Length: 0 } => "empty string",
        string text => text,
        _ => "other",
    };

    public static Money WithDiscount(Money price, decimal percentOff) =>
        price with { Amount = price.Amount * (1 - percentOff / 100) };
}

// --- dotnet-core/references/dependency-injection.md: IOptions registration and injection ---
public sealed class OrdersOptions
{
    public const string SectionName = "Orders";
    public int PageSize { get; init; } = 20;
}

public sealed class OrdersService(IOptions<OrdersOptions> options, IOptionsMonitor<OrdersOptions> monitor)
{
    public int PageSize => options.Value.PageSize;
    public int CurrentPageSize => monitor.CurrentValue.PageSize;
}

public static class OptionsSnippets
{
    public static void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<OrdersOptions>()
            .Bind(configuration.GetSection(OrdersOptions.SectionName))
            .Validate(options => options.PageSize > 0, "PageSize must be positive")
            .ValidateOnStart();
    }
}

// --- dotnet-aspnetcore/references/minimal-apis.md: handler shape without a web host ---
public sealed record Order(int Id, string Customer);

public interface IOrderRepository
{
    Task<Order?> FindAsync(int id, CancellationToken ct);
    Task<Order> AddAsync(Order order, CancellationToken ct);
}

public static class EndpointSnippets
{
    public static async Task<IResult> GetOrderAsync(int id, IOrderRepository repository, CancellationToken ct)
    {
        Order? order = await repository.FindAsync(id, ct);
        return order is null ? TypedResults.NotFound() : TypedResults.Ok(order);
    }

    public static async Task<IResult> CreateOrderAsync(Order request, IOrderRepository repository, CancellationToken ct)
    {
        Order created = await repository.AddAsync(request, ct);
        return TypedResults.Created($"/orders/{created.Id}", created);
    }
}

#if EFCORE
// --- dotnet-efcore/references/query-performance.md: deferred execution + AsNoTracking ---
public static class QuerySnippets
{
    public static IQueryable<Order> RecentOrders(IQueryable<Order> orders, int minId) =>
        orders.Where(order => order.Id >= minId).AsNoTracking().OrderBy(order => order.Id);

    public static async Task<List<Order>> MaterializeAsync(IQueryable<Order> orders, CancellationToken ct) =>
        await orders.AsNoTracking().Take(50).ToListAsync(ct);
}
#endif
