# @html-props/core

A reactive props & state layer for native Custom Elements powered by signals.

## Features

- **Declarative Props**: Define props via a simple config object.
- **Type Inference**: Automatically infers prop types for class and constructor.
- **Automatic Reactivity**: Props map to signals and trigger updates.
- **Attribute Reflection**: Sync props to attributes automatically.
- **Zero Third-Party Dependencies**: Lightweight and standard-compliant (depends only on `@html-props/signals`).

## Usage

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';

class MyElement extends HTMLPropsMixin(HTMLElement, {
  count: prop(0, { attribute: true }),
}) {
  render() {
    return document.createTextNode(`Count: ${this.count}`);
  }
}

customElements.define('my-element', MyElement);
```

## Custom Rendering

By default, the mixin reconciles the previous and new `render()` output in place when props change, preserving focus,
scroll position, and DOM state. You can override this behavior for fine-grained manual updates using the `update()`
method.

```typescript
class MyElement extends HTMLPropsMixin(HTMLElement, {
  count: prop(0, { type: Number }),
}) {
  render() {
    // Called for initial render
    return document.createTextNode(`Count: ${this.count}`);
  }

  update() {
    // Called for subsequent updates
    // Manually call render() if needed
    const newContent = this.render();

    // Example: Manual DOM update
    this.firstChild!.textContent = newContent.textContent;

    // Or fallback to default reconciliation behavior if needed
    // this.defaultUpdate();
  }
}
```

### Manual Updates

Multiple prop/signal writes or `requestUpdate()` calls in the same tick are automatically coalesced into a single
microtask render pass. If you need to trigger a re-render manually (e.g., when external state changes), call
`requestUpdate()`. Use `forceUpdate()` when you need an immediate synchronous re-render.

```typescript
// Schedule a coalesced microtask re-render
this.requestUpdate();

// Flush synchronously (bypasses reconciliation)
this.forceUpdate();
```
