# @html-props/built-ins

A collection of wrapper classes for standard HTML elements that support the declarative props API.

## Usage

```typescript
import { Button, Div, P } from '@html-props/built-ins';

const myDiv = new Div({
  style: { padding: '1rem' },
  content: [
    new P({ textContent: 'Hello World' }),
    new Button({
      onclick: () => console.log('Clicked!'),
      content: 'Click Me',
    }),
  ],
});

document.body.appendChild(myDiv);
```

## Features

- Declarative API for creating DOM elements
- Support for `ref` prop
- Support for `style` object
- Support for `dataset` object (including `dataset.key` for reconciliation)
- Support for `content` (children)
- Support for event listeners (`onclick`, etc.)
- Type-safe (when used with `lib.dom`)

## Browser Support & Safari Polyfill

`@html-props/built-ins` uses standard **Customized Built-in Elements** (`{ extends: 'div' }`, `{ extends: 'button' }`,
etc.) so every wrapper remains a true native HTML element (`instanceof HTMLButtonElement`, native form participation,
and built-in accessibility).

| Browser                       | Support           |
| ----------------------------- | ----------------- |
| Chromium (Chrome, Edge, etc.) | Native            |
| Firefox                       | Native            |
| Safari / WebKit (macOS & iOS) | Requires polyfill |

Safari/WebKit does not natively implement Customized Built-in Elements. To support Safari in v1, load a polyfill such as
[`@ungap/custom-elements`](https://github.com/ungap/custom-elements) **before** importing `@html-props/built-ins`:

### Option 1: Script Tag (HTML `<head>`)

```html
<script src="https://unpkg.com/@ungap/custom-elements"></script>
<script type="module" src="./main.js"></script>
```

### Option 2: ES Module Import (Entrypoint)

```typescript
// Must be imported before @html-props/built-ins
import '@ungap/custom-elements';
import { Button, Div } from '@html-props/built-ins';
```

> **Note:** Autonomous custom elements created with `HTMLPropsMixin(HTMLElement)` (including `@html-props/core` and
> `@html-props/layout`) and native intrinsic elements in `@html-props/jsx` (`<div>`, `<button>`, etc.) work natively in
> Safari without a polyfill.
