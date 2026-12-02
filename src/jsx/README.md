# HTML Props JSX - JSX Runtime for HTML Props

HTML Props JSX is a JavaScript library that provides a JSX runtime for the
[@html-props/core](https://jsr.io/@html-props/core) library. This library enables the use of JSX syntax for templating
in web components built with HTML Props.

## Features

- **JSX Syntax**: Use JSX syntax to define the structure of your web components.
- **Native Intrinsic Elements**: Render standard HTML tags (`<div>`, `<button>`, `<ul>`, `<li>`, etc.) directly as
  native DOM elements.
- **Integration with HTML Props**: Seamlessly renders `HTMLPropsMixin` custom elements and `@html-props/built-ins`
  wrappers.
- **Reconciliation `key` Forwarding**: Automatically forwards the JSX `key` prop to `dataset.key` without clobbering
  other `dataset` fields.
- **Fragments**: Group sibling nodes with `<>...</>` or `<Fragment>`.
- **TypeScript Support**: Typed intrinsic elements, `key`, `ref`, `style`, and `dataset` props.

## Installation

Add the package to your project.

```sh
deno add jsr:@html-props/jsx@^1.0.0-beta
```

## Usage

### Configuring the Compiler

To enable JSX typings, configure your compiler options as follows:

```jsonc
"compilerOptions": {
  // ...
  "jsx": "react-jsx",
  "jsxImportSource": "@html-props/jsx"
}
```

### Configuring the Transpiler

Configure your transpiler to enable the JSX runtime.

```ts
esbuild.build({
  // ...
  jsx: 'automatic',
  jsxImportSource: '@html-props/jsx',
});
```

### Defining a Custom Element with JSX

You can render both native intrinsic HTML elements and `HTMLPropsMixin` components:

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
      <div class='task-list'>
        <h2>Tasks</h2>
        <ul>
          {this.tasks.map((task) => (
            <li key={`task-${task.id}`} dataset={{ status: 'open' }}>
              {task.title}
            </li>
          ))}
        </ul>
      </div>
    );
  }
}

TaskList.define('task-list');
```

### Keys and List Reconciliation

The JSX `key` prop (`string | number`) is automatically forwarded to `dataset.key` on both intrinsic HTML elements and
custom element components so `@html-props/core`'s reconciler preserves element identity across re-renders. Explicit
`dataset` fields are preserved and never clobbered.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

## Contributing

Contributions are welcome! Please open an issue or submit a pull request on GitHub.
