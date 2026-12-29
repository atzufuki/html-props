# JSX Support

Use JSX syntax for templating in your components. `@html-props/jsx` supports both native intrinsic HTML elements
(`<div>`, `<h1>`, `<button>`, etc.) and `HTMLPropsMixin` custom element classes (including `@html-props/built-ins`).

## Installation

```bash
deno add jsr:@html-props/jsx@^1.0.0-rc.1
```

## Configuration

Configure your compiler options in `deno.json`:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@html-props/jsx"
  }
}
```

## Usage

### Intrinsic HTML Elements

Lowercase JSX tags create standard native HTML elements via `document.createElement()` — no `@html-props/built-ins`
package or Safari polyfill required:

```tsx
import { HTMLPropsMixin } from '@html-props/core';

class MyElement extends HTMLPropsMixin(HTMLElement) {
  render() {
    return (
      <div class='container' style={{ padding: '1rem' }}>
        <h1>Hello JSX</h1>
        <p>This is rendered using JSX!</p>
      </div>
    );
  }
}

MyElement.define('my-element');
```

### Custom Elements & Built-ins

Uppercase JSX tags instantiate `HTMLPropsMixin` components and `@html-props/built-ins` wrappers directly, passing props
and mapping JSX `children` to `content`:

```tsx
import { HTMLPropsMixin, prop } from '@html-props/core';
import { Button } from '@html-props/built-ins';

class Counter extends HTMLPropsMixin(HTMLElement, {
  count: prop(0),
}) {
  render() {
    return (
      <>
        <span>Count: {this.count}</span>
        <Button onclick={() => this.count++}>Increment</Button>
      </>
    );
  }
}

Counter.define('my-counter');
```

### List Keys & Reconciliation

The JSX `key` prop (`string | number`) is automatically forwarded to `dataset.key` so `@html-props/core`'s reconciler
preserves DOM identity, focus, and state during list updates. Any other explicit `dataset` fields are preserved:

```tsx
import { HTMLPropsMixin, prop } from '@html-props/core';

interface Task {
  id: number;
  title: string;
}

class TaskList extends HTMLPropsMixin(HTMLElement, {
  tasks: prop<Task[]>([]),
}) {
  render() {
    return (
      <ul>
        {this.tasks.map((task) => (
          <li key={`task-${task.id}`} dataset={{ role: 'task-item' }}>
            {task.title}
          </li>
        ))}
      </ul>
    );
  }
}

TaskList.define('task-list');
```

### Native SVG Rendering & Reconciliation

Intrinsic SVG tags (`<svg>`, `<path>`, `<circle>`, `<rect>`, `<g>`, `<defs>`, `<linearGradient>`, etc.) are
automatically created in the SVG namespace (`http://www.w3.org/2000/svg`) via `document.createElementNS()`. SVG
attributes — including `viewBox`, `class`/`className` (mapped to `class`), and `xlink:*` namespaced attributes — are set
as attributes and morphed in place by `@html-props/core`'s reconciler without losing SVG namespace semantics:

```tsx
import { HTMLPropsMixin, prop } from '@html-props/core';

class StatusDot extends HTMLPropsMixin(HTMLElement, {
  active: prop(false),
}) {
  render() {
    return (
      <svg width='16' height='16' viewBox='0 0 16 16' role='img' aria-label='Status'>
        <circle cx='8' cy='8' r='6' fill={this.active ? '#22c55e' : '#94a3b8'} />
      </svg>
    );
  }
}

StatusDot.define('status-dot');
```

### Controlled `<select>` Reconciliation

On intrinsic `<select>` elements, `value` and `selectedIndex` (as well as `value` on `<textarea>`) are deferred and
applied **after** child `<option>` elements are appended or reconciled. This ensures the selected option stays in sync
both on initial render and when options update dynamically:

```tsx
import { HTMLPropsMixin, prop } from '@html-props/core';

class ColorPicker extends HTMLPropsMixin(HTMLElement, {
  color: prop('purple'),
  options: prop<string[]>(['purple', 'teal', 'amber']),
}) {
  render() {
    return (
      <select
        value={this.color}
        onchange={(e: Event) => {
          this.color = (e.target as HTMLSelectElement).value;
        }}
      >
        {this.options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  }
}

ColorPicker.define('color-picker');
```

### Refs (Object & Callback Refs)

Intrinsic HTML and SVG elements accept both `ref()` objects (`{ current: T | null }`) and callback refs
(`(el: T | null) => void`). During reconciliation, `@html-props/core` keeps the ref synced to the surviving live DOM
element rather than a discarded intermediate node, and clears the previous ref if the ref changes or the element is
removed:

```tsx
import { HTMLPropsMixin, ref } from '@html-props/core';

class SearchBox extends HTMLPropsMixin(HTMLElement) {
  private inputRef = ref<HTMLInputElement>();

  mountedCallback() {
    this.inputRef.current?.focus();
  }

  render() {
    return (
      <div>
        <input ref={this.inputRef} type='search' placeholder='Search...' />
        <button
          ref={(el) => {
            if (el) el.dataset.ready = 'true';
          }}
        >
          Go
        </button>
      </div>
    );
  }
}

SearchBox.define('search-box');
```

### CSS Custom Properties (`--*`) on Intrinsic Elements

The `style` prop (`JSXStyle`) on intrinsic HTML and SVG elements accepts typed CSS custom properties (`--*`) alongside
standard `CSSStyleDeclaration` properties. Custom properties are applied via `element.style.setProperty()` and synced
automatically during reconciliation:

```tsx
import { HTMLPropsMixin, prop } from '@html-props/core';

class AccentBadge extends HTMLPropsMixin(HTMLElement, {
  accent: prop('#a78bfa'),
}) {
  render() {
    return (
      <span
        style={{
          '--badge-accent': this.accent,
          border: '1px solid var(--badge-accent)',
          color: 'var(--badge-accent)',
          padding: '0.25rem 0.5rem',
        }}
      >
        v1.0
      </span>
    );
  }
}

AccentBadge.define('accent-badge');
```
