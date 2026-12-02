# Signals

Fine-grained reactivity for your components. Signals are the backbone of reactivity in html-props. They allow you to
create state that automatically updates your UI when changed.

## Installation

```bash
deno add @html-props/signals@^1.0.0-beta
```

## Basic Usage

Create a writable signal with `signal(initialValue)`. Call the signal as a function (or `.get()`) to read its value, and
use `.set()` or `.update()` to change it. Writes that produce the same value (`Object.is`) are ignored.

```typescript
import { effect, signal } from '@html-props/signals';

const count = signal(0);

// Effects run immediately and re-run whenever tracked dependencies change
const dispose = effect(() => {
  console.log(`The count is ${count()}`);
});

count.set(1); // Logs: "The count is 1"
count.set(2); // Logs: "The count is 2"
count.update((n) => n + 1); // Logs: "The count is 3"

// Stop the effect when no longer needed
dispose();
```

Effects can also return a cleanup function that runs before each re-execution and on disposal, or accept an
`AbortSignal` via `effect(fn, { signal: controller.signal })`.

## Using Signals in Components

Component props are internally backed by signals. You can also use standalone signals for local state.

```typescript
import { HTMLPropsMixin } from '@html-props/core';
import { Button } from '@html-props/built-ins';
import { signal } from '@html-props/signals';

class Counter extends HTMLPropsMixin(HTMLElement) {
  // Local state
  count = signal(0);

  render() {
    return new Button({
      textContent: `Count: ${this.count()}`,
      onclick: () => this.count.update((n) => n + 1),
    });
  }
}
```

## Computed Values

`computed()` creates a **lazily-evaluated** `ReadonlySignal<T>` derived from other signals. It only runs its computation
when read (or observed by an active effect), caches the result until its dependencies change, and skips notifying
downstream consumers when the derived value is unchanged (`Object.is`).

```typescript
import { computed, signal } from '@html-props/signals';

const count = signal(1);
const double = computed(() => count() * 2);

console.log(double()); // 2 (computed on demand)
count.set(3);
console.log(double()); // 6
```

## Batching Updates

`batch()` defers effect execution until the callback finishes, so multiple signal updates trigger each affected effect
only once. Nested batches flush when the outermost `batch()` completes.

```typescript
import { batch, effect, signal } from '@html-props/signals';

const firstName = signal('Ada');
const lastName = signal('Lovelace');

effect(() => {
  console.log(`${firstName()} ${lastName()}`);
});
// Logs: "Ada Lovelace"

batch(() => {
  firstName.set('Grace');
  lastName.set('Hopper');
});
// Logs once: "Grace Hopper"
```

## Untracked Reads

`untracked()` reads a signal or executes a callback without subscribing the currently running `effect()` or `computed()`
to those reads.

```typescript
import { effect, signal, untracked } from '@html-props/signals';

const count = signal(0);
const prefix = signal('Count');

effect(() => {
  // Re-runs when `count` changes, but NOT when `prefix` changes
  const label = untracked(prefix);
  console.log(`${label}: ${count()}`);
});
```

## Read-Only Signals

`readonly()` wraps a writable `Signal<T>` as a `ReadonlySignal<T>` (exposing only call / `.get()` without `.set()` or
`.update()`), allowing modules or components to expose reactive state safely while keeping writes internal.

```typescript
import { readonly, signal } from '@html-props/signals';

const _count = signal(0);
export const count = readonly(_count);

console.log(count()); // 0
// count.set(1); // Type error: Property 'set' does not exist on type 'ReadonlySignal<number>'
```
