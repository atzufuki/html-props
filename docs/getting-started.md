# Introduction

`@html-props/core` is a lightweight library with zero third-party dependencies that brings a type-safe props API and
declarative rendering to native Custom Elements. It bridges the gap between plain HTML attributes and the rich data
requirements of modern applications.

## Why HTML Props?

Standard HTML is limited to string-based attributes and imperative DOM manipulation. `html-props` solves this by
providing:

- **Type-Safe Props**: Create components which can take in objects, arrays, functions and even elements as props.
- **Declarative Layouts**: Build your UI with a clean, nested, and fully typed API. No more imperative spaghetti.
- **Native Standards**: Relies on Custom Element standards. No opinionated patterns or paradigms.
- **Zero Third-Party Dependencies**: No framework lock-in or external runtime dependencies (`@html-props/core` depends
  only on `@html-props/signals`). Just a simple mixin for your native HTMLElement classes.

It's the missing piece of Custom Elements. HTML Props brings declarativeness with rich data types and type safety to
native components.

## Works With Any Web Component

The `HTMLPropsMixin` adds a props API to any standard-compliant web component. Whether you are wrapping built-in HTML
elements, writing your own custom elements from scratch, or using components made with other libraries, you can use
`HTMLPropsMixin` to get a declarative props API.

See the [Guide](guide.md) for examples of wrapping native and third-party components.

# Installation

You can install `@html-props/core` via JSR or import it directly from a CDN.

## Using Deno

```bash
deno add @html-props/core@^1.0.0-rc.1
```

## Using npm

```bash
npx jsr add @html-props/core@^1.0.0-rc.1
```

## CDN (ES Modules)

```typescript
import { HTMLPropsMixin } from 'https://esm.sh/jsr/@html-props/core';
```

# Quick Start

To scaffold a new project quickly, use the CLI tool.

See the [Create App](create.md) documentation for details.

# Browser Support

- **Chromium, Firefox, and Safari/WebKit (native, no polyfill):** `@html-props/core` (autonomous custom elements
  extending `HTMLElement`), `@html-props/signals`, `@html-props/layout`, and `@html-props/jsx` (with autonomous custom
  elements or native intrinsic HTML elements).
- **Safari/WebKit polyfill required for Customized Built-in Elements:** `@html-props/built-ins` (and any custom elements
  defined with `{ extends: '...' }`) use the standard Customized Built-in Elements API, which is native in Chromium and
  Firefox and requires a polyfill such as [`@ungap/custom-elements`](https://github.com/ungap/custom-elements) on
  Safari/WebKit. Load the polyfill before importing `@html-props/built-ins` — see
  [Built-in Elements](built-ins.md#browser-support--safari-compatibility).
