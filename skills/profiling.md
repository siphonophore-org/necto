# Profiling

How to find and fix slow C# in this plugin. It covers CPU, memory, allocations, locks, library queries, the reverse proxy, calls to other servers, and the processes the plugin starts. Every other language is out of scope.

## When to Profile

Profile only when there is a reason. Never profile to look for something to improve.

Start when one of these is true.

* A user or a test reports that something is slow, uses too much memory, or starves playback.
* A change adds or alters a loop, a library query, or a call to another server on a path that runs for every item, event, or record, such as a library event handler, a script trigger, a DDNS run, or **Refresh request status**.
* A change touches the proxy's request path, such as `ConnectionGate`, `ProxyPolicyMiddleware`, `BlockFilter`, or `RequestRateLimiter`, where a delay is a delay on every page and stream through the proxy.
* A number in a test run or a task run grew from one release to the next.

Without one of these, do not profile. Code that has no symptom and no change is not a problem.

## The Tiers

Profiling has three tiers. Start at Tier 1. Go up a tier only when the one below could not answer the question. Most issues end at Tier 1 or Tier 2.

| Tier | Answers | Budget | Needs a test server |
| :--- | :--- | :--- | :--- |
| 1. Time One Method | Is this code slow by itself | 10 minutes | No |
| 2. Trace One Task | Which code dominates one slow task, route, or burst of events | 30 minutes | Yes |
| 3. Go Deeper | Why memory grows, or what a second path costs | Ask first | Yes |

* **Tier 1** is a temporary timing test in the test project. It needs no server and no library.
* **Tier 2** is one CPU trace and counters of one task, route, or burst of events on a Jellyfin 12.4 test server. Pick the one path the issue points at, with test data built once by the [recipe](#the-test-data).
* **Tier 3** is a heap dump, larger test data, or a second path. Stop and ask before you start it.

### The Budget

* Each tier has a time budget. When it runs out, stop and report what you have, even when it is inconclusive.
* Profile one path per issue. Never sweep every path "to be sure".
* Stop as soon as the goal is met or the cause is proven.
* Write the tier, the path, and the stop reason in the report.

## The Rule

Measure first, change second, measure again. A change made for speed is not done until a number shows it is faster and the tests still pass.

* Never optimize from a guess. A hot path you cannot show is not a hot path.
* Never trade correctness, a safety limit, or a [security](code.md#security) rule for speed.
* Keep the simplest code that meets the goal. Stop when the goal is met.

## Goals

State the goal before you measure. A goal names the operation, the data size, and the limit.

| Good | Bad |
| :--- | :--- |
| A scan that adds 2,000 episodes takes under 5% longer with **Requests**, **Issues**, and **Scripts** on | Make library events faster |
| An **Update DDNS** run with 20 records finishes in under 10 seconds | Make DDNS faster |

The plugin runs inside Jellyfin on the user's server. Treat its CPU, memory, and disk as shared. A task that is fast but starves playback has failed.

## Check These First

These causes are common. Check each against the code before you measure anything.

| Check | Usual cause |
| :--- | :--- |
| A loop that asks Jellyfin the same question for every item, user, or request | The answer does not change inside a run, so ask once per run |
| Work on the proxy's request path that reads the settings, builds a list, or takes a lock | `ConnectionGate`, `ProxyPolicyMiddleware`, and `BlockFilter` run for every connection or request, so read the current `ProxyRuntime` and build anything costly with the snapshot |
| A database write for every connection or request | The write is not buffered. `BlockFilter` and `AccessRecorder` buffer theirs and write the visitor history once a minute |
| A script event handler that builds an `EventContext` no script reads | The handler skips `ScriptDispatcher.HasScriptsFor` or `ScriptDispatcher.WantsItem` |
| A DDNS run that pushes an address the provider already holds | The record skips `UpdatePolicy`, which compares the address with live DNS |
| A settings save on every run | State that changes each run belongs in its own file, as `StatusStoreService` keeps the DDNS status |
| A log string built in a hot loop | The string is built even when the level is off |
| A Jellyfin event handler that does the work itself | A library scan fires it for every item, so queue the work and return |
| A library query with no `Limit` or type filter | It reads the whole library on every call |

If the code shows the cause, a Tier 1 test is enough to prove it.

## The Test Data

Tier 2 needs data that is big enough to show the problem and no bigger.

* Use a test server, never a server people use. The local one is `/Applications/Jellyfin.app` at `http://localhost:8096`, with its data in `~/.local/share/jellyfin`.
* For a library event path, add one library of a few hundred short clips, turn on the tools the path runs through, then scan it once.
* For the proxy, add one route to this Jellyfin and send it repeated `curl` calls from a second shell.
* Set up only what the path needs, such as one DDNS record, or one script on the trigger in question.
* Write down the number of items, routes, records, or scripts in the report.
* Never build bigger data to prove a scaling claim. Ask first, at Tier 3.

## Tools

Use only the tools Microsoft ships for .NET. They need the .NET 10 SDK, the same as the repo, so check it first.

```bash
dotnet --list-sdks
```

Install the tools once. Update them with `dotnet tool update --global` and the same name.

```bash
dotnet tool install --global dotnet-trace
```

```bash
dotnet tool install --global dotnet-counters
```

```bash
dotnet tool install --global dotnet-gcdump
```

The tools install to `~/.dotnet/tools`. On macOS that folder can be missing from `PATH`, because the dotnet installer writes the literal text `~/.dotnet/tools` to `/etc/paths.d`, and a shell does not expand it. Add this line to `~/.zshrc` and open a new shell.

```bash
export PATH="$PATH:$HOME/.dotnet/tools"
```

Check that each tool runs.

```bash
dotnet-trace --version
```

| Question | Tool |
| :--- | :--- |
| Which methods use the CPU | `dotnet-trace` |
| Is the process healthy over time | `dotnet-counters` |
| What holds the memory | `dotnet-gcdump` |
| How fast is this one method | A temporary test with `Stopwatch` and `GC.GetAllocatedBytesForCurrentThread()` |
| How long did this run take | A `Stopwatch` in a temporary test, or `dotnet test` timing |
| How long does a route take | `curl` with `-w "%{time_total}"`, per step 8 of [Tier 2](#tier-2-trace-one-task) |
| Which script run is slow | The run's length in the script's **History** |

A trace is a `.nettrace` file, which `dotnet-trace` writes by default. Open it in PerfView on Windows, or turn it into a speedscope file and open that at [speedscope.app](https://www.speedscope.app). Pass `--format Speedscope` to `collect` to get both files in one step, or convert a trace later.

```bash
dotnet-trace convert run.nettrace --format Speedscope -o run
```

This writes `run.speedscope.json`. Keep every trace, dump, and test output outside the repository.

## Tier 1: Time One Method

A method with no I/O is best measured alone.

* Write a temporary xUnit test in the test project that times the method with `Stopwatch` and reads `GC.GetAllocatedBytesForCurrentThread()` before and after. Take the difference on the same thread, since the counter covers only the current thread. Write the numbers with `ITestOutputHelper`, and read them with `--logger "console;verbosity=detailed"`. Never commit the test.
* Build and run in `Release`, with `dotnet test -c Release`, and without a debugger.
* Warm up first. Call the method a few times before you measure, so the JIT is not in the number.
* Run it many times and take the median. One run proves nothing.
* Run it before and after the change, on the same machine, with nothing else busy.
* Give it realistic input. A loop of three items hides what a loop of 10,000 shows.
* Never commit the test, its output, or any trace.

To see where the time goes inside the method, trace the test host. Make the test loop for at least 10 seconds, so a trace has time to attach. Do not use `dotnet-trace collect -- dotnet test`. It traces the `dotnet test` command and not the test code, and it can hang. Run the tests in one shell and attach from another.

```bash
dotnet test -c Release --filter FullyQualifiedName~MyTimingTest
```

Find the test host process id, which is the newest `testhost` process.

```bash
pgrep -f testhost
```

```bash
dotnet-trace collect --process-id <pid> --duration 00:00:08 --format Speedscope -o ~/Desktop/method.nettrace
```

For what holds the memory, take a heap dump of the same process, and read it.

```bash
dotnet-gcdump collect --process-id <pid> -o ~/Desktop/method.gcdump
```

```bash
dotnet-gcdump report ~/Desktop/method.gcdump
```

## Tier 2: Trace One Task

The plugin runs in Jellyfin's process, and so does the proxy, which is its own Kestrel host inside it. Attach to that process on the test server. Trace one task, one route, or one burst of events, the one the issue points at.

1. Build in `Release` and install the build on the test server. On the local one, quit Jellyfin, unzip the build into its plugin folder, remove any other `Necto_*` folder, and start it again. Take the version from `build.yaml`.

    ```bash
    ./build.sh Release
    ```

    ```bash
    osascript -e 'quit app "Jellyfin"'
    ```

    ```bash
    unzip -o dist/necto-<version>.zip -x meta.json -d ~/.local/share/jellyfin/plugins/Necto_<version>
    ```

    ```bash
    open -a Jellyfin
    ```

    Wait until `curl -s http://localhost:8096/health` answers `Healthy`, then build the test data.
2. Find Jellyfin's process id with `dotnet-trace ps`. When the server runs in a container, run the Linux build of the tool inside the container, from the same `/tmp` as Jellyfin, since a tool on the host cannot reach the process.
3. Record a CPU trace while the slow run goes. Use the `dotnet-sampled-thread-time` profile, since the default one adds JIT and loader events and grows large.

    ```bash
    dotnet-trace collect --process-id <pid> --profile dotnet-sampled-thread-time --duration 00:01:00 -o ~/Desktop/run.nettrace
    ```

4. Start the slow work while the trace runs, such as **Update DDNS**, **Check storage**, a library scan with **Requests** and **Scripts** on, a script's **Run now**, or a burst of `curl` calls through a route.
5. Convert the trace and read it in speedscope. Every thread is sampled, so an idle thread shows as `UNMANAGED_CODE_TIME`. `wgsidecar` and a script's commands run as processes of their own, so their CPU is not in the trace. Time spent waiting on them shows as idle, so credit it to the nearest plugin frame above it.

    ```bash
    dotnet-trace convert ~/Desktop/run.nettrace --format Speedscope -o ~/Desktop/run
    ```

6. For counters, record while the run goes, and read allocation, collections, thread pool queue length, and lock contentions.

    ```bash
    dotnet-counters collect --process-id <pid> --counters System.Runtime --format json --duration 00:01:00 -o ~/Desktop/counters
    ```

7. For what holds the memory, take a heap dump in the middle of the run and again after it, and read both.

    ```bash
    dotnet-gcdump collect --process-id <pid> -o ~/Desktop/mid.gcdump
    ```

8. To time an administrator route, such as `/Proxy/Routes/All` or `/Dashboard/Map`, make an API key in **Dashboard > API Keys** and send it in an `Authorization` header.

    ```bash
    curl -s -o /dev/null -w "%{time_total}" -H 'Authorization: MediaBrowser Token="<key>"' "http://localhost:8096/Proxy/Routes/All"
    ```

## Tier 3: Go Deeper

Stop and ask before you start Tier 3. Say what Tier 2 left unanswered and what you will do.

* Take a heap dump in the middle of the run and after it, per the memory step of Tier 2.
* Grow the test data to the size the issue needs.
* Trace a second path only when the first trace points at it.

## Reading a Trace

* **Inclusive time** is a method plus everything it calls. **Exclusive time** is the method alone. Start from the largest inclusive plugin frame and walk down to the largest exclusive one.
* A frame in `System.Threading` or a wait is time spent blocked. Find what it waits on, since more CPU will not help.
* Many small frames in the allocator or the GC point to allocation pressure. Read the allocation counters, then find the allocating call.
* Time spent in a `Task` that never shows CPU is waiting on I/O. Count the calls before you tune one call.
* A plugin frame that wraps Jellyfin's or YARP's own work, such as `ProxyPolicyMiddleware`, is inclusive of that work. Look at its callees before blaming it.

## Common Fixes

Try these in order. Each is cheaper and safer than the next.

1. **Do less.** Skip a record whose address already matches, or an event no script, request, or issue waits on. Stop a pass at the first answer.
2. **Do it once.** Hoist work out of a loop. Cache a result for the length of one run, never across runs unless it is invalidated.
3. **Do it in bulk.** One query for a set, not one per row. One write for a batch, as the visitor history takes its buffered rows once a minute.
4. **Do it together.** Run independent calls with `ConcurrentTaskRunner` from Stolon, with a limit that respects the other server.
5. **Allocate less.** Use `Span<T>`, `StringBuilder`, pooled buffers, and `static` lambdas where a trace shows allocation pressure. Never do this without a number.
6. **Stream, never buffer.** Read a file or a response as a stream. Never load a large file into memory.

### Library Queries

* Ask Jellyfin's library once per run for a set, not once per item.
* Ask only for the fields and item types the work reads.
* Gather a burst of library events per title and check them once they settle, as `FulfillmentWatcher` and `IssueFileWatcher` do.
* Keep a cached answer for the length of one run, and never across runs unless a change clears it. `LibraryMatcher` keeps its index current from the library's own events.

### The Proxy

* Keep the work for each connection and request small and free of locks. Read the current `ProxyRuntime` from `ProxyRuntimeHolder`, never the saved settings.
* Refuse a connection in `ConnectionGate` or `BlockFilter`, before TLS starts, where a refusal costs least.
* Never loosen a ban, a rate limit, a connection cap, or `StallGuardStream` for speed.

### Async and Threads

* Never block on a task with `.Result` or `.Wait()`. It starves the thread pool.
* Pass the `CancellationToken` through, so a stopped run stops working.
* Hold a lock for the shortest time, and never across an `await`.
* Bound every queue and every degree of parallelism.

### Calls to Other Servers

* Reuse the named `HttpClient`s from `IHttpClientFactory`. Never build a new one per call.
* Make fewer, larger calls over many small ones when the other server offers a bulk route.
* Never loosen `SsrfGuard`, the redirect refusal, the retry handler, or a record's pause after failures for speed.

### Child Processes

* Run a script's commands through `CommandRunner`, which `ScriptRunner` keeps to **Runs at once**. Never raise that limit to hide a slow script.
* Never raise a command's timeout to hide a slow command.
* `SidecarProcess` runs one `wgsidecar`, built on `wireguard-go`, for each tunnel. A change to a tunnel's peers or limits reaches it live, so never restart a tunnel for one.

### Logging

* Use the `ILogger` templates in [logging.md](logging.md#messages). Never build the message with string interpolation.
* A log in a hot loop costs even when the level is off. Move it out of the loop or guard it with `IsEnabled`.

## Proving the Result

1. Measure the same scenario before and after, with the same data and the same machine. Record both numbers.
2. Run the tests for every layer the change touches, per [testing.md](testing.md#layers).
3. For a change to the proxy's request path, run the proxy tests and open a route through the proxy on the test server. A faster wrong answer is a bug.
4. Check that memory and the thread count stay flat across a long run.
5. Report the numbers in the commit message or the report, as before and after for the same operation.

## What Not to Do

* Never ship a profiler, a timing test, a `Stopwatch`, an allocation counter, or a timing log in the plugin.
* Never commit trace files, gcdumps, or timing output.
* Never raise a timeout or lower a retry count to hide a slow call.
* Never remove a ban, a limit, a check, or a guard to gain speed.
* Never profile a Debug build. Use `Release`.
* Never change a [stop and ask](../starthere.md#stop-and-ask) item without approval, even when it is the cause.

## Checklist

* [ ] The reason to profile is a symptom, a change to a hot path, or a number that grew.
* [ ] The tier, the path, and the stop reason are in the report.
* [ ] The goal names the operation, the data size, and the limit.
* [ ] A trace, a counter, or a timed test shows where the time or memory goes.
* [ ] The fix is the simplest one that meets the goal.
* [ ] Before and after numbers exist for the same operation and data.
* [ ] A `Release` build was measured.
* [ ] The tests for every touched layer pass, and a proxy change was tried through a route on the test server.
* [ ] No profiler code, trace file, timing test, or output is in the diff.
* [ ] Anything on the stop and ask list, such as the proxy's protection, was approved first.
