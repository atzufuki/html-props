# Core Concepts

## Wrapping Components

The `HTMLPropsMixin` is designed to work with any standard-compliant web component. As long as the base class adheres to
the Custom Elements specification, you can wrap it to gain the benefits of the props API. This includes native HTML
elements and components authored in other frameworks.

Here's an example of wrapping a built-in element to enable declarativity:

```typescript
import { HTMLPropsMixin } from '@html-props/core';

// Wrap the native HTMLButtonElement
const Button = HTMLPropsMixin(HTMLButtonElement).define('button-with-props', {
  extends: 'button',
});

// Now use it declaratively
new Button({
  textContent: 'Click me',
  onclick: () => console.log('clicked'),
  style: { backgroundColor: 'purple', color: 'white' },
});
```

The same pattern applies to components from other libraries, such as Material Web:

```typescript
import { HTMLPropsMixin } from '@html-props/core';
import { MdFilledButton } from '@material/web/button/filled-button.js';

// Wrap Material Web's button with HTMLPropsMixin
const FilledButton = HTMLPropsMixin(MdFilledButton).define('md-filled-button-with-props');

// Use it declaratively
new FilledButton({
  textContent: 'Submit',
  disabled: false,
  onclick: () => console.log('clicked'),
});
```

## Defining Custom Props APIs

When you extend `HTMLPropsMixin(HTMLElement)`, you can define a declarative API for your component using the `prop()`
helper. This eliminates the boilerplate typically required for Custom Elements by automatically handling:

- **Property Access**: Typed getters and setters.
- **Attribute Reflection**: Syncing properties to attributes (and vice-versa) with type coercion.
- **Event Emission**: Dispatching change events when properties update.

### Basic Usage

Pass a configuration object as the second argument to the mixin. The keys become the property names on your element.

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';
import { Button, Div } from '@html-props/built-ins';

class Counter extends HTMLPropsMixin(HTMLElement, {
  // Type inferred from default value (Number)
  count: prop(0),
}) {
  render() {
    return new Div({
      content: [
        new Div({ textContent: `Count: ${this.count}` }),
        new Button({
          textContent: 'Increment',
          onclick: () => this.count++,
        }),
      ],
    });
  }
}

Counter.define('my-counter');
```

### Advanced Configuration

The `prop()` helper accepts a second argument for fine-grained control over attributes and events.

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';

class MyElement extends HTMLPropsMixin(HTMLElement, {
  // 1. Simple props (Type inferred from default)
  count: prop(0),
  isActive: prop(false),
  label: prop('Start'),

  // 2. Explicit Types (Unions, Nullables)
  mode: prop<'light' | 'dark'>('light'),
  user: prop<User | null>(null, { type: Object }),

  // 3. Full Configuration
  myProp: prop('val', {
    attribute: true, // Reflect to lowercase attribute name ('myprop')
    // or attribute: 'my-attr' for a custom attribute name
    event: 'my-prop-change', // Dispatch CustomEvent on change
  }),
}) {}
```

### Attribute Reflection

Setting `attribute: true` reflects a prop using the standard HTML/Lit lowercase attribute convention
(`key.toLowerCase()`, e.g., `myProp` -> `myprop`, `tabIndex` -> `tabindex`). To reflect to a kebab-case or otherwise
custom attribute name, pass a string instead:

```typescript
class MyElement extends HTMLPropsMixin(HTMLElement, {
  isActive: prop(false, { attribute: true }), // Reflects to "isactive"
  userName: prop('', { attribute: 'user-name' }), // Reflects to "user-name"
}) {}
```

### Native Properties

You can provide default values for native DOM properties directly. These are **not** reactive (no signals created). In
accordance with the WHATWG HTML Custom Elements specification (§4.13.2, which forbids custom element constructors from
mutating attributes or children), native DOM defaults and constructor-passed DOM props (`style`, `dataset`, inline `on*`
handlers, and standard attributes/properties) are applied on first connection in `connectedCallback()`, not inside
`constructor()`. Signal-backed `prop()` values are initialized in `constructor()`.

```typescript
class MyElement extends HTMLPropsMixin(HTMLElement, {
  tabIndex: 0,
  role: 'button',
  style: { color: 'red' }, // Merged with existing styles on first connect
}) {}
```

### Inline Styles & CSS Custom Properties

The `style` prop accepts a `StyleProp` (`CSSStyleObject | string`), where `CSSStyleObject` extends
`Partial<CSSStyleDeclaration>` with typed CSS custom properties (`--*`):

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';
import { Div } from '@html-props/built-ins';

class ThemedCard extends HTMLPropsMixin(HTMLElement, {
  accent: prop('#a78bfa'),
}) {
  render() {
    return new Div({
      textContent: 'Themed card',
      style: {
        '--card-accent': this.accent,
        border: '1px solid var(--card-accent)',
        color: 'var(--card-accent)',
        padding: '1rem',
      },
    });
  }
}

ThemedCard.define('themed-card');
```

CSS custom properties are applied via `element.style.setProperty()` and cleanly removed via
`element.style.removeProperty()` if omitted on a subsequent render or set to `''`.

## Shadow DOM

Components render into Light DOM by default. To opt into Shadow DOM, use either standard `this.attachShadow()` or the
declarative `static shadowRootOptions` class field. `HTMLPropsMixin` automatically renders and reconciles into the
attached `ShadowRoot` — including for `mode: 'closed'` roots where `this.shadowRoot` is `null`.

### Declarative `static shadowRootOptions`

Declare `static shadowRootOptions` with any standard `ShadowRootInit` options to attach a shadow root automatically on
construction:

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';
import { Div } from '@html-props/built-ins';

class ShadowCard extends HTMLPropsMixin(HTMLElement, {
  title: prop('Card'),
}) {
  static shadowRootOptions: ShadowRootInit = { mode: 'open' };

  render() {
    return new Div({ textContent: this.title });
  }
}

ShadowCard.define('shadow-card');
```

### Standard `this.attachShadow()`

You can also call the native `this.attachShadow()` method in your `constructor()` (or on a base class). Calling
`this.attachShadow({ mode: 'closed' })` keeps `element.shadowRoot` as `null` externally while `HTMLPropsMixin`
internally tracks the returned `ShadowRoot` for rendering and reconciliation:

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';
import { Div } from '@html-props/built-ins';

class ClosedShadowCard extends HTMLPropsMixin(HTMLElement, {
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

ClosedShadowCard.define('closed-shadow-card');
```

## Lifecycle Hooks

Since HTML Props components are standard Web Components, you can use the standard `connectedCallback()` and
`disconnectedCallback()` methods, or the higher-level `mountedCallback()` and `unmountedCallback()` hooks provided by
`HTMLPropsMixin`.

### connectedCallback()

Called synchronously when the component is connected to the DOM. Always call `super.connectedCallback()` first so
`HTMLPropsMixin` applies deferred props, attaches refs, and runs the initial render.

### disconnectedCallback()

Called synchronously when the component is disconnected from the DOM. Always call `super.disconnectedCallback()` so
`HTMLPropsMixin` disposes reactive effects, cancels pending updates, clears refs, and disconnects event listeners.

```typescript
import { HTMLPropsMixin } from '@html-props/core';
import { signal } from '@html-props/signals';
import { Div } from '@html-props/built-ins';

class Timer extends HTMLPropsMixin(HTMLElement) {
  // Internal state with signal
  count = signal(0);
  intervalId: number | undefined;

  connectedCallback() {
    super.connectedCallback();
    console.log('Timer connected');
    this.intervalId = setInterval(() => {
      this.count.update((c) => c + 1);
    }, 1000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    console.log('Timer disconnected');
    clearInterval(this.intervalId);
  }

  render() {
    return new Div({ textContent: `Seconds: ${this.count()}` });
  }
}
```

### mountedCallback()

An optional hook scheduled via `queueMicrotask()` after `connectedCallback()` finishes applying initial props, attaching
refs, and running the initial render. Because it runs in a microtask after the synchronous mount completes:

- The full rendered DOM subtree (including child components and parent render passes) is ready for layout measurement,
  focusing child refs, or triggering async data fetches.
- Updating parent props from a child's `mountedCallback()` will not collide with the parent's initial render cycle.
- If the element is disconnected before the microtask runs, `mountedCallback()` is skipped automatically.
- You do **not** need to call `super.mountedCallback()`.

### unmountedCallback()

An optional hook called synchronously during `disconnectedCallback()` after `HTMLPropsMixin` has torn down reactive
effects, scheduled updates, refs, and event listeners. It pairs with `mountedCallback()` so you can handle mount/unmount
logic cleanly without overriding `connectedCallback()` or `disconnectedCallback()`.

```typescript
import { HTMLPropsMixin, ref } from '@html-props/core';
import { Input } from '@html-props/built-ins';

class AutoFocusInput extends HTMLPropsMixin(HTMLElement) {
  private inputRef = ref<HTMLInputElement>();
  private abortController: AbortController | null = null;

  mountedCallback() {
    // Runs in a microtask after initial DOM mount completes
    this.inputRef.current?.focus();
    this.abortController = new AbortController();
    window.addEventListener('resize', this.handleResize, {
      signal: this.abortController.signal,
    });
  }

  unmountedCallback() {
    // Runs synchronously when disconnected from the DOM
    this.abortController?.abort();
    this.abortController = null;
  }

  private handleResize = () => {
    // Handle window resize
  };

  render() {
    return new Input({ ref: this.inputRef, placeholder: 'Type here...' });
  }
}

AutoFocusInput.define('auto-focus-input');
```

## Custom Rendering

By default, components use a **reconciliation algorithm** to efficiently update the DOM when properties change. Instead
of replacing all children, HTML Props compares the previous and new render output and applies only the necessary
changes. This preserves focus, scroll position, and animation state.

For lists of items, use `dataset.key` to help the reconciler identify elements:

```typescript
render() {
  return new Ul({
    content: this.items.map(item =>
      new Li({
        dataset: { key: `item-${item.id}` },  // Stable key
        textContent: item.name,
      })
    ),
  });
}
```

See the [Reconciliation Guide](reconciliation.md) for details on how matching works and when to use keys.

### Controlling Updates

Reactive prop and signal updates (as well as manual `requestUpdate()` calls) are automatically coalesced and flushed in
a single microtask pass, so multiple writes in the same tick trigger only one `render()` pass without needing manual
`batch()` wrappers.

You can customize how updates are applied by implementing an `update()` method or using `forceUpdate()`.

### The update() Method

Define an `update()` method to take full control of subsequent renders. The initial render is always handled
automatically. When defined, this method is called instead of the default reconciliation.

```typescript
import { HTMLPropsMixin, prop } from '@html-props/core';

class MyElement extends HTMLPropsMixin(HTMLElement, {
  count: prop(0),
}) {
  render() {
    // Called for initial render
    // Also called manually in update() if needed
    return document.createTextNode(`Count: ${this.count}`);
  }

  update() {
    // Called ONLY for updates (not initial render)
    // Manually call render() if needed
    const newContent = this.render() as Text;

    // Perform fine-grained DOM updates
    this.firstChild!.textContent = newContent.textContent;
  }
}
```

### Fallback to Reconciliation

You can call `this.defaultUpdate()` to fall back to the default reconciliation behavior:

```typescript
update() {
  if (this.needsCustomLogic) {
    // Custom DOM manipulation
    this.updateSpecificParts();
  } else {
    // Use reconciliation (default)
    this.defaultUpdate();
  }
}
```

### Force Full Re-render

If you need to bypass reconciliation and flush synchronously (e.g., for immediate synchronous DOM readback, resetting
third-party widgets, or triggering CSS animations), use `forceUpdate()`:

```typescript
class MyComponent extends HTMLPropsMixin(HTMLElement) {
  resetContent() {
    // Bypasses reconciliation, replaces all children
    this.forceUpdate();
  }
}
```

## Refs

Refs provide a way to access the underlying DOM elements created by your components. While `html-props` is declarative,
there are times when you need to imperatively modify a child, such as managing focus, triggering media playback, or
integrating with third-party DOM libraries.

### Creating Refs

The standard way to create a ref is using the `ref` helper.

```typescript
import { HTMLPropsMixin, prop, ref } from '@html-props/core';
import { Input } from '@html-props/built-ins';

class MyForm extends HTMLPropsMixin(HTMLElement) {
  // Initialize the ref
  inputRef = ref<HTMLInputElement>();

  connectedCallback() {
    super.connectedCallback();
    // Access the DOM node after mount
    this.inputRef.current?.focus();
  }

  render() {
    // Pass the ref object to the element
    return new Input({ ref: this.inputRef });
  }
}
```

### Accessing Refs

The ref object has a single property, `current`.

- **Before Mount**: `current` is `null`.
- **After Mount**: `current` holds the DOM element.
- **After Unmount**: `current` is reset to `null`.

Because refs are tied to the lifecycle of the element, you should access them in `connectedCallback` or event handlers,
not during `render`.

### Callback Refs

Instead of a ref object, you can pass a function to the `ref` attribute. This gives you more control over when refs are
set and unset.

The callback receives the DOM element when the component mounts, and `null` when it unmounts.

```typescript
render() {
  return new Input({
    ref: (el) => {
      if (el) {
        console.log('Element mounted:', el);
        el.focus();
      } else {
        console.log('Element unmounted');
      }
    }
  });
}
```
