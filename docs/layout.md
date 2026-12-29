# Layout System

The `@html-props/layout` package provides a set of layout components inspired by Flutter, making it easy to build
responsive and flexible UIs without writing complex CSS.

## Installation

```bash
deno add @html-props/layout@^1.0.0-rc.1
```

## Components

### Row & Column

Flexbox containers for arranging children horizontally (`Row`) or vertically (`Column`).

```typescript
import { Column, Row } from '@html-props/layout';
import { Div } from '@html-props/built-ins';

new Column({
  gap: '1rem',
  content: [
    new Row({
      mainAxisAlignment: 'spaceBetween',
      content: [
        new Div({ textContent: 'Left' }),
        new Div({ textContent: 'Right' }),
      ],
    }),
    new Div({ textContent: 'Bottom' }),
  ],
});
```

#### Properties

| Property             | Type                                                                             | Default   | Description                    |
| -------------------- | -------------------------------------------------------------------------------- | --------- | ------------------------------ |
| `mainAxisAlignment`  | `start` \| `end` \| `center` \| `spaceBetween` \| `spaceAround` \| `spaceEvenly` | `start`   | Alignment along the main axis  |
| `crossAxisAlignment` | `start` \| `end` \| `center` \| `stretch` \| `baseline`                          | `stretch` | Alignment along the cross axis |
| `gap`                | `string`                                                                         | `0`       | Gap between children           |
| `wrap`               | `nowrap` \| `wrap` \| `wrap-reverse`                                             | `nowrap`  | Flex wrap behavior             |

### Container

A convenience widget that combines common painting, positioning, and sizing properties. Clearing any style prop back to
`''` cleanly resets that inline style without clobbering unrelated user-supplied styles.

```typescript
import { Container } from '@html-props/layout';
import { Span } from '@html-props/built-ins';

new Container({
  width: '200px',
  height: '200px',
  color: '#f0f0f0',
  padding: '20px',
  radius: '8px',
  shadow: '0 2px 4px rgba(0,0,0,0.1)',
  content: new Span({ textContent: 'Hello' }),
});
```

#### Properties

| Property            | Type     | Description                                                         |
| ------------------- | -------- | ------------------------------------------------------------------- |
| `width`, `height`   | `string` | Dimensions (e.g. `'100px'`, `'100%'`)                               |
| `padding`, `margin` | `string` | Spacing (e.g. `'1rem'`, `'10px 20px'`)                              |
| `color`             | `string` | Background color (`background-color`)                               |
| `border`            | `string` | Border shorthand (e.g. `'1px solid black'`)                         |
| `radius`            | `string` | Border radius (`border-radius`)                                     |
| `shadow`            | `string` | Box shadow (`box-shadow`, e.g. `'0 2px 4px rgba(0,0,0,0.1)'`)       |
| `alignment`         | `string` | Align child within container (`Alignment` key or CSS `place-items`) |

### Stack

Overlaps its children. Useful for positioning elements on top of each other.

```typescript
import { Container, Stack } from '@html-props/layout';

new Stack({
  content: [
    new Container({ width: '100px', height: '100px', color: 'red' }),
    new Container({ width: '50px', height: '50px', color: 'blue' }),
  ],
});
```

### Center

Centers its child within itself.

```typescript
import { Center } from '@html-props/layout';
import { Span } from '@html-props/built-ins';

new Center({
  content: new Span({ textContent: 'Centered!' }),
});
```

### Padding

Adds padding around its child.

```typescript
import { Padding } from '@html-props/layout';
import { Div } from '@html-props/built-ins';

new Padding({
  padding: '2rem',
  content: new Div({ textContent: 'Content with padding' }),
});
```

### SizedBox

A box with a specified size. If given a child, it forces the child to have its specific width and/or height.

```typescript
import { SizedBox } from '@html-props/layout';

new SizedBox({
  width: '20px', // Spacer
});
```

### Grid

A CSS Grid layout container.

```typescript
import { Grid } from '@html-props/layout';
import { Div } from '@html-props/built-ins';

new Grid({
  columns: 'repeat(3, 1fr)',
  gap: '1rem',
  content: [
    new Div({ textContent: 'Item 1' }),
    new Div({ textContent: 'Item 2' }),
    new Div({ textContent: 'Item 3' }),
  ],
});
```

#### Properties

| Property  | Type     | Default  | Description                       |
| --------- | -------- | -------- | --------------------------------- |
| `columns` | `string` | `'1fr'`  | CSS `grid-template-columns` value |
| `rows`    | `string` | `'auto'` | CSS `grid-template-rows` value    |
| `gap`     | `string` | `'0'`    | CSS `gap` between grid tracks     |

### Expanded

Expands a child of a `Row` or `Column` so it fills the available space along the main axis. `Expanded` sets
`display: flex`, `min-width: 0`, and `min-height: 0` by default so overflowing children can shrink properly inside flex
containers.

```typescript
import { Expanded, Row } from '@html-props/layout';
import { Button, Input, Span } from '@html-props/built-ins';

new Row({
  gap: '0.5rem',
  crossAxisAlignment: 'center',
  content: [
    new Span({ textContent: 'Search:' }),
    new Expanded({
      flex: 1,
      content: new Input({ placeholder: 'Type a query...', style: { width: '100%' } }),
    }),
    new Button({ textContent: 'Go' }),
  ],
});
```

#### Properties

| Property | Type     | Default | Description                                             |
| -------- | -------- | ------- | ------------------------------------------------------- |
| `flex`   | `number` | `1`     | Flex grow/shrink factor applied to `element.style.flex` |

### MediaQuery

`MediaQuery` is a reactive singleton service that tracks viewport dimensions and breakpoint flags using
`@html-props/signals`. Reading any `MediaQuery` signal inside a component's `render()` automatically subscribes the
component to window `resize` updates (batched so a resize triggers only one re-render). When `window` is unavailable
(e.g., SSR/non-browser environments), it defaults to `1024 × 768` with `devicePixelRatio: 1`.

```typescript
import { HTMLPropsMixin } from '@html-props/core';
import { Container, MediaQuery } from '@html-props/layout';
import { Span } from '@html-props/built-ins';

class ViewportBanner extends HTMLPropsMixin(HTMLElement) {
  render() {
    const label = MediaQuery.isMobile() ? 'Mobile' : MediaQuery.isTablet() ? 'Tablet' : 'Desktop';

    return new Container({
      padding: MediaQuery.isMobile() ? '0.75rem' : '1.5rem',
      content: new Span({
        textContent: `${label} (${MediaQuery.width()} × ${MediaQuery.height()})`,
      }),
    });
  }
}

ViewportBanner.define('viewport-banner');
```

#### Signals

| Signal             | Type                      | Description                                              |
| ------------------ | ------------------------- | -------------------------------------------------------- |
| `width`            | `Signal<number>`          | Current `window.innerWidth` (default `1024`)             |
| `height`           | `Signal<number>`          | Current `window.innerHeight` (default `768`)             |
| `devicePixelRatio` | `Signal<number>`          | Current `window.devicePixelRatio` (default `1`)          |
| `isMobile`         | `ReadonlySignal<boolean>` | Computed: `true` when `width() < 768`                    |
| `isTablet`         | `ReadonlySignal<boolean>` | Computed: `true` when `width() >= 768 && width() < 1024` |
| `isDesktop`        | `ReadonlySignal<boolean>` | Computed: `true` when `width() >= 1024`                  |

### Responsive

Renders different content depending on the active `MediaQuery` breakpoint (`mobile`, `tablet`, or `desktop`) with
automatic fallbacks when a breakpoint prop is omitted.

```typescript
import { Column, Responsive, Row } from '@html-props/layout';
import { Div } from '@html-props/built-ins';

new Responsive({
  mobile: new Column({
    gap: '1rem',
    content: [
      new Div({ textContent: 'Stacked Panel A' }),
      new Div({ textContent: 'Stacked Panel B' }),
    ],
  }),
  desktop: new Row({
    gap: '2rem',
    content: [
      new Div({ textContent: 'Side-by-Side Panel A' }),
      new Div({ textContent: 'Side-by-Side Panel B' }),
    ],
  }),
});
```

#### Properties

| Property  | Type                     | Default | Fallback Order                  | Description                                      |
| --------- | ------------------------ | ------- | ------------------------------- | ------------------------------------------------ |
| `mobile`  | `Node \| Node[] \| null` | `null`  | `mobile` → `tablet` → `desktop` | Rendered when `MediaQuery.isMobile()` is `true`  |
| `tablet`  | `Node \| Node[] \| null` | `null`  | `tablet` → `desktop` → `mobile` | Rendered when `MediaQuery.isTablet()` is `true`  |
| `desktop` | `Node \| Node[] \| null` | `null`  | `desktop` → `tablet` → `mobile` | Rendered when `MediaQuery.isDesktop()` is `true` |

### LayoutBuilder

Builds layout dynamically from its own container's measured dimensions using `ResizeObserver` (rather than the global
viewport). `LayoutBuilder` fills its parent (`display: block`, `width: 100%`, `height: 100%`), invokes `builder` with
reactive `{ width, height }` values whenever resized, and automatically disconnects the observer when unmounted.

```typescript
import { Column, LayoutBuilder, Row } from '@html-props/layout';
import { Div } from '@html-props/built-ins';

new LayoutBuilder({
  builder: ({ width }: { width: number; height: number }) => {
    const items = [
      new Div({ textContent: 'Card 1' }),
      new Div({ textContent: 'Card 2' }),
    ];

    return width < 500 ? new Column({ gap: '0.75rem', content: items }) : new Row({ gap: '1.5rem', content: items });
  },
});
```

#### Properties

| Property  | Type                                                                         | Required | Description                                                     |
| --------- | ---------------------------------------------------------------------------- | -------- | --------------------------------------------------------------- |
| `builder` | `(constraints: { width: number; height: number }) => Node \| Node[] \| null` | Yes      | Function invoked with the element's observed `contentRect` size |
