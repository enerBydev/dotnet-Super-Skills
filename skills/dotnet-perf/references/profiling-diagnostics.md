---
title: Profiling and diagnostics
skill: dotnet-perf
tech:
  - performance
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/core/diagnostics/
  - https://learn.microsoft.com/dotnet/core/diagnostics/tools-overview
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-trace
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-dump
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-gcdump
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-stack
  - https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-monitor
  - https://learn.microsoft.com/dotnet/core/diagnostics/eventpipe
  - https://learn.microsoft.com/dotnet/core/diagnostics/debug-highcpu
  - https://learn.microsoft.com/dotnet/core/diagnostics/observability-with-otel
license: CC-BY-4.0
---

# Profiling and diagnostics

> Destilado de la documentación oficial con atribución (CC BY 4.0).

The .NET diagnostics tools attach to a running process over a diagnostic port
and collect runtime data. They are the first step of every performance
investigation: find *where* the cost is before changing code.

## Choosing the tool

| Symptom | First | Then |
| --- | --- | --- |
| General slowness, high CPU | `dotnet-counters` | `dotnet-trace` + flame graph |
| GC pauses, allocation churn | `dotnet-counters` | `dotnet-trace` (`gc-verbose`) |
| Growing memory | `dotnet-counters` (heap size, LOH) | `dotnet-gcdump`, then `dotnet-dump` |
| Suspected leak or hang | `dotnet-stack` (stacks now) | `dotnet-dump` + `gcroot`, `syncblk` |
| Production, automated | `dotnet-monitor` + OpenTelemetry | continuous profiling |

## dotnet-counters

A performance monitoring tool for ad-hoc health monitoring and first-level
investigation. It observes counters published through the `EventCounter` API
or the `Meter` API.

```bash
dotnet-counters ps
dotnet-counters monitor --process-id 1234 --counters System.Runtime
dotnet-counters collect --process-id 1234 --format json -o counters.json
```

- `monitor` refreshes values on screen (`--refresh-interval` seconds);
  `collect` writes CSV or JSON for post-processing; `ps` lists processes.
- `System.Runtime` includes CPU time, working set, allocation total, GC
  collection counts, GC pause time, heap size and fragmentation by generation,
  thread pool and lock contention counters.
- Overhead is low, but it is not zero: use it to find a suspicious signal, then
  move to a trace.
- On Linux/macOS the tool and the target must run as the same user (or root)
  and share `TMPDIR`, otherwise the command times out.

## dotnet-trace

Collects .NET traces of a running process without a native profiler, built on
[EventPipe](https://learn.microsoft.com/dotnet/core/diagnostics/eventpipe).

```bash
dotnet-trace ps
dotnet-trace collect --process-id 1234 --profile dotnet-sampled-thread-time,dotnet-common
dotnet-trace collect --process-id 1234 --duration 00:00:00:20 -o app.nettrace
dotnet-trace convert app.nettrace --format speedscope
dotnet-trace report app.nettrace topN
```

- Profiles are predefined provider sets: `dotnet-common`, `dotnet-sampled-thread-time`
  (samples thread stacks at ~1 ms, the basis for CPU flame graphs),
  `gc-verbose`, `gc-collect`, `database`. Without `--profile`, `--providers`
  or `--clrevents`, it defaults to `dotnet-common` + `dotnet-sampled-thread-time`.
- Output formats: `nettrace` (default), `Chromium`, `Speedscope`. View
  `nettrace` in PerfView or Visual Studio; `speedscope` files open in the
  speedscope viewer; Chromium traces open in Chrome DevTools.
- `report topN` ranks methods by exclusive or inclusive time without leaving
  the terminal.
- `collect-linux` (Linux, root, kernel 6.4+ with `CONFIG_USER_EVENTS`) uses
  `user_events` to unite managed events, OS/kernel events and native stacks in
  one trace. Starting in .NET 10 EventPipe can emit to `user_events`.
- Buffering matters: the default buffer is 256 MB and events are dropped when
  it overflows. Increase `--buffersize` or reduce providers if events go
  missing; the tool also exposes a `Block` buffering mode (requires a .NET 11+
  target runtime) that slows the app instead of dropping events.

## dotnet-dump

Collects and analyzes core dumps without a native debugger (Windows, Linux,
macOS).

```bash
dotnet-dump collect --process-id 1234 --type Heap -o app.dmp
dotnet-dump analyze app.dmp -c "clrstack" -c "dumpheap -stat" -c "exit"
```

- Dump types: `Full` (all memory incl. module images), `Heap` (heap + threads,
  no mapped images), `Mini`, `Triage` (small, PII removed).
- SOS commands worth knowing: `clrstack` (managed stacks), `clrthreads`,
  `dumpheap -stat` (types by count and size), `dumpheap -type <name>`,
  `gcroot <addr>` (why an object is alive), `pe` (print exception),
  `syncblk` (lock owners and waiters), `eeheap -gc`, `verifyheap`.
- It is not a native debugger: native frames are not shown. Use `dotnet-dump`
  when `lldb` is not available, for example on Alpine.
- In containers the process needs `ptrace` capability (`--cap-add=SYS_PTRACE`).

## dotnet-gcdump

Collects a GC dump of a live process through EventPipe, useful to compare
object counts over time, inspect roots and get heap statistics.

```bash
dotnet-gcdump collect --process-id 1234
dotnet-gcdump report dump.gcdump
```

- Collection **triggers a generation 2 GC** and can suspend the runtime for a
  long time on a large heap: do not use it casually in production.
- The `.gcdump` holds type and root statistics, not full process memory; it can
  be opened in PerfView or Visual Studio on Windows. On non-Windows there is no
  viewer: collect there, analyze on Windows.
- `report` prints a heap-stat table (size, count, type) straight to stdout.

## dotnet-stack

Prints managed stacks for all threads, quickly, without a dump.

```bash
dotnet-stack report --process-id 1234
```

Use it for a first look at a hang, a deadlock suspicion or thread pool
starvation; follow with a dump if you need heap or lock details.

## dotnet-monitor

An agent for production: monitors .NET applications and collects diagnostic
artifacts (dumps, traces, logs, metrics) on demand or by rules, exposed over an
HTTP API with API-key authentication. It keeps diagnostics available in
production without attaching interactive tools to every pod.

## EventPipe

EventPipe is the runtime component behind `dotnet-counters`, `dotnet-trace`,
`dotnet-gcdump` and `dotnet-monitor`. It aggregates runtime events (GC, JIT,
threading, exceptions) and events from `EventSource` instances, serializes them
as `.nettrace`, and streams them in-process or out-of-process through the
diagnostic port.

- Cross-platform and no admin/root required (unlike ETW or `perf_events`).
- Scope is managed code and the runtime: managed frames only. For native
  frames, kernel events or CPU sampling of native code, combine with OS tools
  (`perf`/LTTng via `perfcollect`, or `collect-linux` on .NET 10+).
- It can also be enabled from the environment:
  `DOTNET_EnableEventPipe=1`, `DOTNET_EventPipeOutputPath`,
  `DOTNET_EventPipeConfig=<provider>:<keywords>:<level>`. In .NET 11,
  `DOTNET_EventPipeBufferingMode` chooses between dropping events and blocking
  writers when the buffer is full.

## OpenTelemetry

For continuous observability instead of ad-hoc collection, .NET apps use
OpenTelemetry (OTel): logs, metrics and distributed traces, exported with OTLP
to any APM backend (Prometheus/Grafana, Azure Monitor, Jaeger...).

- .NET already provides the APIs: `ILogger` for logs, `Meter` for metrics,
  `ActivitySource`/`Activity` for traces. OTel packages collect and export
  them; the app does not depend on a vendor API.
- Out-of-process collection is possible with EventPipe: `dotnet-monitor` can
  read logs and metrics without changing code.
- The Aspire `ServiceDefaults` project configures OTel (including runtime
  instrumentation and the OTLP exporter) for services, with or without the
  rest of Aspire.

## Reading a flame graph

A flame graph is an aggregated view of sampled stacks:

- Each rectangle is a method (a frame) and its width is the share of samples
  where that frame was on the stack: wider = more cost.
- The y-axis is stack depth: a frame's children are drawn above it, its callers
  below.
- The x-axis is *not time*: samples are merged and sorted alphabetically, so
  do not read the graph left to right as a timeline.
- Look for wide "plateaus": a method that is wide with little width above it
  is spending time in itself (self time); a wide method whose children are
  wide points at the callees.
- Compare two graphs (before/after, or two workloads) instead of judging one
  in isolation.

To generate one on Linux from a `perf` trace, the .NET high-CPU tutorial uses
Brendan Gregg's FlameGraph scripts:

```bash
sudo perf record -p 2266 -g
sudo perf script | FlameGraph/stackcollapse-perf.pl | FlameGraph/flamegraph.pl > flamegraph.svg
```

On Windows, open the `nettrace` in PerfView: **CPU Stacks** view, then the
**CallTree** tab. In Visual Studio, open the trace and use the CPU Usage view.

## Overhead and safety

- Collection costs something: sampling profiles are cheap, `gc-verbose` and
  heap dumps are not. Prefer the shortest useful window.
- Dumps and gcdumps can be large and can pause the process; check free disk
  and container memory limits.
- Run tools as the same user as the app (or root), and remember `TMPDIR`
  on Unix.
- A dump contains application data: handle it as sensitive, delete it when done.
- Don't leave a trace session running after the investigation.

## Sources

- Microsoft Learn: [Diagnostics tools overview](https://learn.microsoft.com/dotnet/core/diagnostics/)
- Microsoft Learn: [.NET diagnostic tools overview](https://learn.microsoft.com/dotnet/core/diagnostics/tools-overview)
- Microsoft Learn: [dotnet-counters](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters)
- Microsoft Learn: [dotnet-trace](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-trace)
- Microsoft Learn: [dotnet-dump](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-dump)
- Microsoft Learn: [dotnet-gcdump](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-gcdump)
- Microsoft Learn: [dotnet-stack](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-stack)
- Microsoft Learn: [dotnet-monitor](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-monitor)
- Microsoft Learn: [EventPipe overview](https://learn.microsoft.com/dotnet/core/diagnostics/eventpipe)
- Microsoft Learn: [Debug high CPU usage](https://learn.microsoft.com/dotnet/core/diagnostics/debug-highcpu)
- Microsoft Learn: [.NET observability with OpenTelemetry](https://learn.microsoft.com/dotnet/core/diagnostics/observability-with-otel)
