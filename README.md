# TurboWarp Events

<img src="assets/block-icon.svg" alt="" width="48" height="48">

English | [日本語](README.ja.md)

Send data with symbol events and manage concurrent receivers and subscriptions.

The standalone bundle `dist/turbowarp-events.js` runs unsandboxed. The catalog declaration requires Named Values. Load it in the same project for event symbols. Add Named Functions for function subscriptions. Projects store the extension ID `kubohiroyaevents`.

## Current behavior

`installEvents(runtime)` installs one service per VM. `symbols/v1.resolveFor` of Named Values (0.11.0 or later) decides whether the calling sprite may use an event. Function subscriptions use `function-calls/v1.callResult` of Named Functions (0.30.0 or later), which reports failure and cancellation. Its `onThread` binds data to the execution thread before the first block runs, and the data is released when the call ends. Older versions of either report `UNAVAILABLE`. Zero-argument handlers get no arguments. Other handlers receive one argument even for arrays.

Inside a Named Values receiver, the event data reporter also reads `eventOf(thread).detail`. Structured Data 0.19.0 exposes the full Named Values event as `@event`. Sends from this extension reach its own receivers only. Neither service forwards messages to the other or takes over the other service's context.

- Bind `forTarget(target)` to a live execution target supplied by the VM. Never take the caller from project input. Each send snapshots receivers and rechecks permissions and identity before starting work.
- Register host callbacks with `receive`. Defaults per receiver are one running job, 32 queued and 32 waiting for space. Limits are 64, 1024 and 1024 respectively. Use `send` for admission and `sendAndWait` for completion. Use `context.sender` inside a receiver so nested sends participate in cycle detection.
- Bind a producer with `bind` and pass only public fields to `tryEmit`. Producers never wait for space. Regular sends preserve object identity while producer notifications use a snapshot.
- Each subscription records the defining target and block ID. Stable function references survive renaming. If a legacy name resolves to a different definition, that delivery fails. Stopping one concurrent VM receiver counts as a cancellation for that delivery.
- The module exports `eventBlockMetadata(projectOpcode?)` for static tools. It describes the saved opcodes, event locations and completion waits. Count saved sites separately from the read-only snapshots returned by `receivers`, `subscriptions` and `sources`.
- Stopping or replacing the project invalidates target ports. Call `reset()` explicitly if the host has no lifecycle events. Use `dispose()` to remove the service.

The unsandboxed extension installs the VM service. Use an event symbol for the send and receive blocks. Each receive hat has its own concurrency limit and uses the host's thread execution port. The event data reporter reads the current thread, including targeted Clones hats. Outside a receiver it returns an empty string and sets `OUTSIDE_EVENT`. Dynamic function subscriptions can be removed by ID. The host can inspect receiver changes with `onChange`.

## Targeted delivery

[Events #4](https://github.com/kubohiroya/turbowarp-events/issues/4) indexes dedicated hats by the actual Target object, symbol ID and hat ID. Use `receive(event, blockId, handler, {targeted: true})` and `sender.deliverTo(target, event, data)`. Clones resolves its own references. The sender takes a snapshot in registration order. A valid destination without matching hats accepts zero deliveries. Missing support returns `UNAVAILABLE`. No ordinary hat or subscription is a fallback.

If the host removes or replaces the VM's `EVENTS_PORT`, the old service cancels its active and pending targeted work at the next step, query or send. Its `capabilities().targeted` becomes false and even cached ports return `UNAVAILABLE` for new targeted registrations and direct sends. Ordinary local delivery can continue while the symbol provider is present. Renew ports and registrations after loading a project or stopping all scripts.

With a stable VM and symbol provider, selecting R matching hats takes O(1 + R) on average. This excludes handler execution, time in queues and the provider’s internal lookup. Each delivery checks permissions for both parties before selection and again for every job at start. Replacing the symbol provider cancels old targeted work when the change is observed on the next step or lookup. The host must release obsolete registrations when editing dedicated hats.

Append new targets to the VM array only once ready. Emit `targetWasRemoved` on deletion and `PROJECT_CHANGED` on block edits. The service indexes appended targets incrementally and rebuilds membership after a replacement, shrink or detected reorder. A host that cannot signal a lifecycle change must call `reset()` and renew its ports and registrations. Use `dispose()` and restore the previous package to roll back. Never redirect individual deliveries to broadcast.

`pnpm test` includes `tests/targeted.test.ts`. With 10, 100 and 1000 targets and two matching hats, it checks six symbol resolutions, at most nine indexed target reads and no unrelated receiver invocations per delivery. It also checks cancellation under saturation, port reset, provider replacement and idle VM steps.

Run `node tests/parallel.vm.mjs` after building with `SCRATCH_VM_PATH` set to the Scratch VM directory and `LOADER_DIR` to the extension loader's `dist/scratch-vm`. It checks parallel scripts, yielding and FIFO with compilation off and on.

Run `node tests/targeted.vm.mjs` with the same settings. For [#462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462) both compiler modes passed with Scratch VM 2.1.46 (`87679cf`) and Extension Loader `c3b8939`. Only the addressed clone receives the data once. After detaching the service, ordinary delivery and standard broadcasts still reach the original and both clones once each. Restart and project replacement invalidate old senders, and a blocked delivery cannot cross into the new project. The test host supplies symbols and registers the dedicated scripts. [#467](https://github.com/kubohiroya/turbowarp-plus-packages/issues/467) covers Clones integration and [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) tracks product verification.

To check both delivery paths, also set `PROVIDERS_DIR` to a directory containing the built packages as `named-values`, `named-functions` and `structured-data` and run `node tests/providers.vm.mjs`. The test also checks concurrent subscriptions on two clones, cancelling queued deliveries, and removing a clone during a call.

Use the same paths and run `node --expose-gc tests/load.vm.mjs 500` for a load test with Named Values. The last argument sets the number of measured batches. Each batch sends three events to two hats on each of eight instances. After 20 warm-up batches the script reports the change in heap used after garbage collection and the median and 95th percentile batch time including VM steps and assertions. These figures depend on the host. The script checks FIFO, individual and global stops, standard broadcasts and restart with the compiler off and on.

## Build and test

Use Node.js 26 and pnpm 12.31.0. The build produces the standalone extension, its manifest, and the typed ESM entry in `lib-module/`.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check
```

Use `pnpm release:archive` for the ZIP and `npm pack --ignore-scripts` for the npm archive. Both commands work locally. Release automation requires a matching version tag and npm publishing configuration.

The [compatibility suite](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) verified SB3 round trips and Plus Packager offline HTML with a local catalog. Repeat the checks through the public catalog after pinning the released versions.

## Host integration

The host supplies an existing event ID and a live target.

```ts
import {installEvents, type EventHost, type Target} from '@kubohiroya/turbowarp-events';

async function example(runtime: EventHost, target: Target, symbolId: string) {
  const service = installEvents(runtime);
  try {
    const port = service.forTarget(target);
    const event = {symbolId};
    const listener = port.receive(event, 'example', ({data}) => { console.log(data); });
    if (!listener.ok) return listener;
    return await port.sendAndWait(event, {amount: 2});
  } finally {
    service.dispose();
  }
}
```

## Tracking

[#442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) · [#446](https://github.com/kubohiroya/turbowarp-plus-packages/issues/446) · [#456](https://github.com/kubohiroya/turbowarp-plus-packages/issues/456) · [#457](https://github.com/kubohiroya/turbowarp-plus-packages/issues/457) · [#458](https://github.com/kubohiroya/turbowarp-plus-packages/issues/458) · [#459](https://github.com/kubohiroya/turbowarp-plus-packages/issues/459) · [#460](https://github.com/kubohiroya/turbowarp-plus-packages/issues/460) · [#461](https://github.com/kubohiroya/turbowarp-plus-packages/issues/461) · [#462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462) · [#463](https://github.com/kubohiroya/turbowarp-plus-packages/issues/463) · [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447)

Build tooling adapted from [turbowarp-extension-template 0.13.5](https://github.com/kubohiroya/turbowarp-extension-template/tree/57bc0de6de4babb5211cc14da9110bed00e1c2a5). [MPL-2.0](LICENSE).
