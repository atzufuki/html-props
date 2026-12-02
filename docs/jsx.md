# JSX Support

Use JSX syntax for templating in your components. `@html-props/jsx` supports both native intrinsic HTML elements
(`<div>`, `<h1>`, `<button>`, etc.) and `HTMLPropsMixin` custom element classes (including `@html-props/built-ins`).

## Installation

```bash
deno add jsr:@html-props/jsx@^1.0.0-beta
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
