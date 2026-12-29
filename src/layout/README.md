# @html-props/layout

Layout components for HTML Props, inspired by Flutter's layout widgets.

## Components

- `Row` - Flex container with horizontal direction
- `Column` - Flex container with vertical direction
- `Expanded` - Expands a child to fill available space in a `Row` or `Column`
- `Stack` - Overlapping children
- `Center` - Centers content
- `Padding` - Adds padding
- `Container` - Box model properties
- `SizedBox` - Fixed size box
- `Grid` - CSS Grid layout container
- `MediaQuery` - Reactive viewport size and breakpoint signals
- `Responsive` - Breakpoint-driven responsive component switcher
- `LayoutBuilder` - Container-size-aware layout builder powered by `ResizeObserver`

## Usage

```typescript
import { Center, Column, Row } from '@html-props/layout';

new Column({
  gap: '1rem',
  content: [
    new Row({
      mainAxisAlignment: 'spaceBetween',
      content: [/* ... */],
    }),
    new Center({
      content: /* ... */,
    }),
  ],
});
```
