# Migration Guide (v0.x → v1.0)

This guide covers the breaking changes and recommended upgrades when migrating from `0.x` or early `1.0.0-beta` releases
to **HTML Props v1.0**.

## 1. Shadow DOM: `static shadowRootOptions` & `this.attachShadow()`

The non-standard `shadow` prop / config option has been removed in favor of standard Web Components APIs. Components
continue to render into Light DOM by default, and `HTMLPropsMixin` automatically renders and reconciles into any
attached `ShadowRoot` — including `mode: 'closed'` roots where `element.shadowRoot` is `null`.

### Before

```typescript
class MyCard extends HTMLPropsMixin(HTMLElement, {
  shadow: true,
  title: prop('Card'),
}) {
  render() {
    return new Div({ textContent: this.title });
  }
}
```

### After (Declarative `static shadowRootOptions`)

```typescript
class MyCard extends HTMLPropsMixin(HTMLElement, {
  title: prop('Card'),
}) {
  static shadowRootOptions: ShadowRootInit = { mode: 'open' };

  render() {
    return new Div({ textContent: this.title });
  }
}
```

### After (Imperative `this.attachShadow()`)

Use native `this.attachShadow()` in `constructor()` when you need full control (for example, closed shadow roots):

```typescript
class ClosedCard extends HTMLPropsMixin(HTMLElement, {
  title: prop('Secret'),
}) {
  constructor(props?: { title?: string }) {
    super(props);
    this.attachShadow({ mode: 'closed' });
  }

  render() {
    return new Div({ textContent: this.title });
  }
}
```

See [Shadow DOM](guide.md#shadow-dom) for more details.

## 2. `computed()` Returns a Lazy, Glitch-Free `ReadonlySignal<T>`

In v1.0, `computed()` returns a `ReadonlySignal<T>` rather than a writable `Signal<T>`:

- **`.set()` and `.update()` are removed** on computed signals. Derived state is strictly read-only.
- **Lazy evaluation:** The compute function runs only when the computed signal is read or observed by an active
  `effect()`, and its result is cached until one of its tracked dependencies changes.
- **Glitch-free & equality-checked:** Diamond dependency graphs recompute without observing stale intermediate values,
  and downstream effects are skipped when the recomputed value is equal (`Object.is`).

### Before

```typescript
const count = signal(1);
const doubled = computed(() => count() * 2);
doubled.set(10); // Previously allowed; now a runtime & type error
```

### After

Update the source `signal()` instead of mutating the derived `computed()` value. Use `readonly()` if you want to expose
a read-only view of a writable signal:

```typescript
import { computed, readonly, signal } from '@html-props/signals';

const _count = signal(1);
export const count = readonly(_count);
export const doubled = computed(() => _count() * 2);

_count.set(5);
console.log(doubled()); // 10
```

See [Signals](signals.md#computed-values) for details.

## 3. Microtask Auto-Flush Render Batching & `forceUpdate()`

Reactive prop updates, signal writes, and manual `requestUpdate()` calls are now **automatically coalesced and flushed
in a single microtask pass** by default. Multiple writes within the same synchronous turn trigger only one `render()` /
reconciliation pass without needing manual `batch()` wrappers around every component mutation.

### Updating Tests & Synchronous DOM Reads

If your code or tests previously read updated DOM synchronously right after mutating a prop or signal, either wait a
microtask or call `forceUpdate()` when you explicitly need an immediate synchronous re-render:

```typescript
// Option 1: Await the microtask flush (recommended)
el.count = 1;
el.label = 'Updated';
await Promise.resolve();
console.log(el.textContent); // Reflects both updates from a single render pass

// Option 2: Flush synchronously (bypasses reconciliation and replaces children)
el.count = 2;
el.forceUpdate();
console.log(el.textContent);
```

## 4. WHATWG-Compliant `connectedCallback()` Deferral of Constructor DOM Props

Per the WHATWG HTML Custom Elements specification (§4.13.2), custom element constructors must not mutate attributes or
children. In v1.0:

- **Signal-backed `prop()` values** are still initialized immediately inside `constructor()`.
- **DOM-mutating constructor props and native defaults** (`style`, `dataset`, inline `on*` handlers, standard DOM
  attributes/properties, and `content`) are deferred and applied on first connection in `connectedCallback()`.

### Migration Impact

If your code or tests create a component and immediately inspect DOM attributes, inline styles, `dataset`, or children
before inserting it into the DOM, connect the element first:

```typescript
const card = new MyCard({
  style: { padding: '1rem' },
  dataset: { role: 'summary' },
});

// Connect to the document before inspecting DOM attributes/styles/children
document.body.appendChild(card);
console.log(card.style.padding); // "1rem"
console.log(card.dataset.role); // "summary"
```

## 5. Lowercase `attribute: true` Reflection & Custom Attribute Names

Setting `attribute: true` on a `prop()` now reflects to the **lowercase property name** (`key.toLowerCase()`), matching
HTML and Lit conventions instead of converting camelCase to kebab-case automatically.

| Prop Definition                                  | Reflected HTML Attribute |
| ------------------------------------------------ | ------------------------ |
| `isActive: prop(false, { attribute: true })`     | `isactive`               |
| `userName: prop('', { attribute: 'user-name' })` | `user-name`              |

### Migration Impact

If your HTML templates, CSS attribute selectors, or callers expect a kebab-case attribute name for a camelCase prop,
pass the attribute name explicitly as a string:

```typescript
class UserBadge extends HTMLPropsMixin(HTMLElement, {
  // Explicitly reflect to "user-name" instead of "username"
  userName: prop('', { attribute: 'user-name' }),
}) {}
```

## 6. Safari Customized Built-in Elements Polyfill for `@html-props/built-ins`

The v1.0 browser support contract makes the Safari requirement for Customized Built-in Elements explicit:

- **No polyfill needed in Safari/WebKit:** Autonomous custom elements (`HTMLPropsMixin(HTMLElement)`),
  `@html-props/core`, `@html-props/signals`, `@html-props/layout`, and native intrinsic HTML/SVG tags in
  `@html-props/jsx` (`<div>`, `<button>`, `<svg>`, etc.) work natively in Chromium, Firefox, and Safari.
- **Polyfill required in Safari/WebKit for `@html-props/built-ins` (and `{ extends: '...' }`):** Because Safari/WebKit
  does not implement Customized Built-in Elements natively, load
  [`@ungap/custom-elements`](https://github.com/ungap/custom-elements) **before** importing `@html-props/built-ins`:

```typescript
// Load before @html-props/built-ins registers customized built-in elements
import '@ungap/custom-elements';
import { Button, Div } from '@html-props/built-ins';
```

Or via a `<script>` tag in `<head>`:

```html
<script src="https://unpkg.com/@ungap/custom-elements"></script>
<script type="module" src="./main.js"></script>
```

See [Built-in Elements — Browser Support & Safari Compatibility](built-ins.md#browser-support--safari-compatibility) for
full details.
