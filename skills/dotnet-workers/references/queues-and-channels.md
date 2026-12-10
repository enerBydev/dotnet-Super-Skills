---
title: Background queues with Channel<T>
skill: dotnet-workers
tech:
  - dotnet-core
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/extensions/channels
  - https://learn.microsoft.com/dotnet/core/extensions/queue-service
  - https://learn.microsoft.com/dotnet/core/extensions/scoped-service
license: CC-BY-4.0
---

# Background queues with Channel<T>

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## Why Channel<T>

`System.Threading.Channels` gives async, thread-safe producer/consumer FIFO
queues. It has been part of the shared framework since .NET Core 3.0 (the
`System.Threading.Channels` NuGet package is only needed for older targets),
so a worker can queue work without an external dependency.

## Creating a channel

```csharp
// Unbounded: every write succeeds immediately - memory grows with the backlog.
Channel<WorkItem> unbounded = Channel.CreateUnbounded<WorkItem>();

// Bounded: the writer waits (backpressure) when the buffer is full.
Channel<WorkItem> bounded = Channel.CreateBounded<WorkItem>(
    new BoundedChannelOptions(capacity: 1_000)
    {
        SingleWriter = true,
        SingleReader = false,
        FullMode = BoundedChannelFullMode.Wait
    });
```

`BoundedChannelFullMode` decides what a full channel does:

| Value | Behavior |
| --- | --- |
| `Wait` (default) | `WriteAsync` waits for space; `TryWrite` returns `false` immediately |
| `DropNewest` | Discards the newest stored item to make room |
| `DropOldest` | Discards the oldest stored item to make room |
| `DropWrite` | Drops the item being written |

Whenever a writer produces faster than a reader consumes, the writer
experiences **backpressure**: that is the intended limit, not a bug. An
unbounded channel has no such limit and can exhaust memory under load.

## Producer and consumer API

| Side | Members |
| --- | --- |
| Writer | `WriteAsync`, `TryWrite`, `WaitToWriteAsync`, `Complete`, `TryComplete` |
| Reader | `ReadAsync`, `ReadAllAsync`, `WaitToReadAsync`, `TryRead`, `TryPeek` |

`Complete()` marks the channel as finished: readers drain the remaining items
and then `ReadAllAsync`/`WaitToReadAsync` complete. Using a channel after it is
closed throws `ChannelClosedException`.

## Queue worker pattern

Official queue-service shape: an interface plus a bounded channel.

```csharp
public interface IBackgroundTaskQueue
{
    ValueTask QueueAsync(Func<CancellationToken, ValueTask> workItem);
    ValueTask<Func<CancellationToken, ValueTask>> DequeueAsync(CancellationToken ct);
}

public sealed class BoundedTaskQueue : IBackgroundTaskQueue
{
    private readonly Channel<Func<CancellationToken, ValueTask>> _queue;

    public BoundedTaskQueue(int capacity) =>
        _queue = Channel.CreateBounded<Func<CancellationToken, ValueTask>>(
            new BoundedChannelOptions(capacity) { FullMode = BoundedChannelFullMode.Wait });

    public ValueTask QueueAsync(Func<CancellationToken, ValueTask> workItem) =>
        _queue.Writer.WriteAsync(workItem);

    public ValueTask<Func<CancellationToken, ValueTask>> DequeueAsync(CancellationToken ct) =>
        _queue.Reader.ReadAsync(ct);
}
```

The consumer is a `BackgroundService`; each item gets its own DI scope.

```csharp
public sealed class QueueWorker(
    IBackgroundTaskQueue queue,
    IServiceScopeFactory scopeFactory,
    ILogger<QueueWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            Func<CancellationToken, ValueTask> workItem;
            try
            {
                workItem = await queue.DequeueAsync(stoppingToken);
            }
            catch (OperationCanceledException) { break; }

            try
            {
                await using AsyncServiceScope scope = scopeFactory.CreateAsyncScope();
                await workItem(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                logger.LogError(ex, "Work item failed");
            }
        }
    }
}
```

Registration: the queue as a singleton whose capacity comes from configuration
(the official sample reads `QueueCapacity`, default 100) and the worker with
`AddHostedService<QueueWorker>()`.

## Shutdown and draining

- On shutdown, stop accepting new items (producers check the stopping token)
  and let the in-flight item finish.
- When no more items can arrive, call `writer.Complete()`; consumers using
  `await foreach (var item in reader.ReadAllAsync(ct))` then exit after draining.
- With several producers, only complete after **all** of them finish.
- Keep drain time inside `HostOptions.ShutdownTimeout`.

## Scaling and ordering

- For multiple consumers set `SingleReader = false`; ordering is no longer
  guaranteed once more than one consumer processes items concurrently.
- Size the capacity from load: too small blocks producers, too large hides the
  problem and grows memory.
- An in-memory queue is not durable: a crash loses queued items. Use it for
  cheap, replayable work; use a durable broker for work that must survive.

## Idempotency and poison messages

Delivery is at-least-once: a retry after a crash or timeout runs the same item
again.

- Give every work item a business id and make the handler idempotent (upsert,
  check-then-act with a unique constraint as the last line of defense).
- Cap attempts per item (for example 3), with a delay between retries.
- After the cap, move the item to a dead-letter sink (channel, table or file),
  log id plus payload summary and emit a metric; never retry forever.
- A poison item that always throws must not block the rest of the queue.
- Alert on dead-letter growth and on queue depth staying at capacity.

## Sources

- Microsoft Learn: [Channels - .NET](https://learn.microsoft.com/dotnet/core/extensions/channels)
- Microsoft Learn: [Create a Queue Service](https://learn.microsoft.com/dotnet/core/extensions/queue-service)
- Microsoft Learn: [Use scoped services within a BackgroundService](https://learn.microsoft.com/dotnet/core/extensions/scoped-service)
