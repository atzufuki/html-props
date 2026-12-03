/**
 * Tests for layout components using Playwright.
 *
 * Tests run in a real browser via Playwright while using Deno.test() as the runner.
 */

import { assertEquals } from 'jsr:@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Layout Tests',
  ...TEST_OPTIONS,
  async fn(t) {
    ctx = await setupBrowser();

    await t.step('Row applies flex styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const row = new Row({
            mainAxisAlignment: 'center',
            gap: '10px',
          });
          document.body.appendChild(row);
          (window as any).testRow = row;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const row = (window as any).testRow;
        return {
          display: row.style.display,
          flexDirection: row.style.flexDirection,
          justifyContent: row.style.justifyContent,
          gap: row.style.gap,
        };
      });

      assertEquals(result.display, 'flex');
      assertEquals(result.flexDirection, 'row');
      assertEquals(result.justifyContent, 'center');
      assertEquals(result.gap, '10px');
    });

    await t.step('Column applies flex styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const col = new Column({
            crossAxisAlignment: 'center',
          });
          document.body.appendChild(col);
          (window as any).testCol = col;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const col = (window as any).testCol;
        return {
          display: col.style.display,
          flexDirection: col.style.flexDirection,
          alignItems: col.style.alignItems,
        };
      });

      assertEquals(result.display, 'flex');
      assertEquals(result.flexDirection, 'column');
      assertEquals(result.alignItems, 'center');
    });

    await t.step('Center applies centering styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { Center } from "./src/layout/mod.ts";
          const center = new Center({});
          document.body.appendChild(center);
          (window as any).testCenter = center;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const center = (window as any).testCenter;
        return {
          display: center.style.display,
          justifyContent: center.style.justifyContent,
          alignItems: center.style.alignItems,
        };
      });

      assertEquals(result.display, 'flex');
      assertEquals(result.justifyContent, 'center');
      assertEquals(result.alignItems, 'center');
    });

    await t.step('Stack applies grid styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { Stack } from "./src/layout/mod.ts";
          const stack = new Stack({
            alignment: 'center',
          });
          document.body.appendChild(stack);
          (window as any).testStack = stack;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const stack = (window as any).testStack;
        return {
          display: stack.style.display,
          gridTemplateAreas: stack.style.gridTemplateAreas,
          placeItems: stack.style.placeItems,
        };
      });

      assertEquals(result.display, 'grid');
      assertEquals(result.gridTemplateAreas, '"stack"');
      // Browser may normalize "center center" to just "center"
      assertEquals(result.placeItems === 'center center' || result.placeItems === 'center', true);
    });

    await t.step('Container applies styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const container = new Container({
            width: '100px',
            height: '100px',
            color: 'red',
            padding: '10px',
          });
          document.body.appendChild(container);
          (window as any).testContainer = container;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const container = (window as any).testContainer;
        return {
          width: container.style.width,
          height: container.style.height,
          backgroundColor: container.style.backgroundColor,
          padding: container.style.padding,
        };
      });

      assertEquals(result.width, '100px');
      assertEquals(result.height, '100px');
      assertEquals(result.backgroundColor, 'red');
      assertEquals(result.padding, '10px');
    });

    await t.step('Container applies boxShadow without attaching ShadowRoot or hiding Light DOM children', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const container = new Container({
            shadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
            content: new Div({ textContent: 'Hello' }),
          });
          document.body.appendChild(container);
          (window as any).testContainer = container;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const container = (window as any).testContainer;
        const child = container.firstElementChild as HTMLElement | null;
        return {
          hasShadowRoot: container.shadowRoot !== null,
          boxShadow: container.style.boxShadow,
          computedBoxShadow: getComputedStyle(container).boxShadow,
          childCount: container.children.length,
          childText: child?.textContent ?? null,
          childRectHeight: child ? child.getBoundingClientRect().height : 0,
        };
      });

      assertEquals(result.hasShadowRoot, false);
      assertEquals(result.boxShadow !== '', true);
      assertEquals(result.computedBoxShadow !== 'none', true);
      assertEquals(result.childCount, 1);
      assertEquals(result.childText, 'Hello');
      assertEquals(result.childRectHeight > 0, true);
    });

    await t.step('Container clears inline styles when props reset to empty strings', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const container = new Container({
            width: '120px',
            height: '80px',
            padding: '10px',
            margin: '5px',
            color: 'red',
            border: '1px solid black',
            radius: '4px',
            shadow: '0 2px 4px black',
            alignment: 'center',
            content: new Div({ textContent: 'Box' }),
          });
          document.body.appendChild(container);
          (window as any).testContainer = container;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const c = (window as any).testContainer;
        const before = {
          width: c.style.width,
          height: c.style.height,
          padding: c.style.padding,
          margin: c.style.margin,
          backgroundColor: c.style.backgroundColor,
          border: c.style.border,
          borderRadius: c.style.borderRadius,
          boxShadow: c.style.boxShadow !== '',
          display: c.style.display,
          placeItems: c.style.placeItems,
          justifyContent: c.style.justifyContent,
          alignItems: c.style.alignItems,
        };

        c.width = '';
        c.height = '';
        c.padding = '';
        c.margin = '';
        c.color = '';
        c.border = '';
        c.radius = '';
        c.shadow = '';
        c.alignment = '';
        await Promise.resolve();

        const after = {
          width: c.style.width,
          height: c.style.height,
          padding: c.style.padding,
          margin: c.style.margin,
          backgroundColor: c.style.backgroundColor,
          border: c.style.border,
          borderRadius: c.style.borderRadius,
          boxShadow: c.style.boxShadow,
          display: c.style.display,
          placeItems: c.style.placeItems,
          justifyContent: c.style.justifyContent,
          alignItems: c.style.alignItems,
        };

        return { before, after };
      });

      assertEquals(result.before.width, '120px');
      assertEquals(result.before.height, '80px');
      assertEquals(result.before.padding, '10px');
      assertEquals(result.before.margin, '5px');
      assertEquals(result.before.backgroundColor, 'red');
      assertEquals(result.before.border, '1px solid black');
      assertEquals(result.before.borderRadius, '4px');
      assertEquals(result.before.boxShadow, true);
      assertEquals(result.before.display, 'grid');
      assertEquals(
        result.before.placeItems === 'center center' || result.before.placeItems === 'center',
        true,
      );
      // `place-items` is a CSS shorthand for `align-items` + `justify-items`; `justifyContent` must remain untouched
      assertEquals(result.before.justifyContent, '');

      assertEquals(result.after, {
        width: '',
        height: '',
        padding: '',
        margin: '',
        backgroundColor: '',
        border: '',
        borderRadius: '',
        boxShadow: '',
        display: 'block',
        placeItems: '',
        justifyContent: '',
        alignItems: '',
      });
    });

    await t.step(
      'Container preserves alignment across parent style morphs and respects explicit style overrides',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class Host extends HTMLPropsMixin(HTMLElement, {
            dimmed: prop(false),
            aligned: prop(true),
          }) {
            render() {
              return [
                new Container({
                  dataset: { key: 'aligned-box' },
                  alignment: this.aligned ? 'center' : '',
                  style: { opacity: this.dimmed ? '0.5' : '1' },
                  content: new Div({ textContent: 'Centered' }),
                }),
                new Container({
                  dataset: { key: 'custom-style-box' },
                  style: {
                    display: 'flex',
                    height: '100%',
                    border: '1px solid blue',
                    boxShadow: '0 1px 2px black',
                  },
                  content: new Div({ textContent: 'Styled' }),
                }),
              ];
            }
          }
          Host.define('container-morph-host');

          const host = new Host();
          document.body.appendChild(host);
          (window as any).testHost = host;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const host = (window as any).testHost;
          const alignedBox = host.querySelector('[data-key="aligned-box"]') as HTMLElement;
          const customBox = host.querySelector('[data-key="custom-style-box"]') as HTMLElement;

          const initialAligned = {
            display: alignedBox.style.display,
            placeItems: alignedBox.style.placeItems,
            opacity: alignedBox.style.opacity,
          };

          const initialCustom = {
            display: customBox.style.display,
            height: customBox.style.height,
            border: customBox.style.border,
            hasBoxShadow: customBox.style.boxShadow !== '',
          };

          // Morph parent style while alignment stays 'center'
          host.dimmed = true;
          await Promise.resolve();

          const afterStyleMorph = {
            sameNode: host.querySelector('[data-key="aligned-box"]') === alignedBox,
            display: alignedBox.style.display,
            placeItems: alignedBox.style.placeItems,
            opacity: alignedBox.style.opacity,
          };

          // Now clear alignment via parent morph
          host.aligned = false;
          await Promise.resolve();
          await Promise.resolve();

          const afterClearAlign = {
            display: alignedBox.style.display,
            placeItems: alignedBox.style.placeItems,
            opacity: alignedBox.style.opacity,
          };

          return { initialAligned, initialCustom, afterStyleMorph, afterClearAlign };
        });

        assertEquals(result.initialAligned.display, 'grid');
        assertEquals(
          result.initialAligned.placeItems === 'center center' || result.initialAligned.placeItems === 'center',
          true,
        );
        assertEquals(result.initialAligned.opacity, '1');

        assertEquals(result.initialCustom, {
          display: 'flex',
          height: '100%',
          border: '1px solid blue',
          hasBoxShadow: true,
        });

        assertEquals(result.afterStyleMorph.sameNode, true);
        assertEquals(result.afterStyleMorph.display, 'grid');
        assertEquals(
          result.afterStyleMorph.placeItems === 'center center' || result.afterStyleMorph.placeItems === 'center',
          true,
        );
        assertEquals(result.afterStyleMorph.opacity, '0.5');

        assertEquals(result.afterClearAlign, {
          display: 'block',
          placeItems: '',
          opacity: '0.5',
        });
      },
    );

    await t.step('SizedBox clears inline styles when props reset to empty strings', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { SizedBox } from "./src/layout/mod.ts";

          class SizedHost extends HTMLPropsMixin(HTMLElement, {
            sized: prop(true),
          }) {
            render() {
              return new SizedBox(
                this.sized
                  ? { dataset: { key: 'sb' }, width: '64px', height: '32px' }
                  : { dataset: { key: 'sb' } },
              );
            }
          }
          SizedHost.define('sized-box-clear-host');

          const box = new SizedBox({ width: '100px', height: '40px' });
          document.body.appendChild(box);

          const styledBox = new SizedBox({ style: { width: '50px' } });
          document.body.appendChild(styledBox);

          const host = new SizedHost();
          document.body.appendChild(host);

          (window as any).testSized = { box, styledBox, host };
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const { box, styledBox, host } = (window as any).testSized;
        const before = { width: box.style.width, height: box.style.height };

        box.width = '';
        box.height = '';
        await Promise.resolve();
        const after = { width: box.style.width, height: box.style.height };

        const styledWidth = styledBox.style.width;

        const morphed = host.querySelector('[data-key="sb"]') as HTMLElement;
        const morphedBefore = { width: morphed.style.width, height: morphed.style.height };
        host.sized = false;
        await Promise.resolve();
        await Promise.resolve();
        const morphedAfter = { width: morphed.style.width, height: morphed.style.height };

        return { before, after, styledWidth, morphedBefore, morphedAfter };
      });

      assertEquals(result.before, { width: '100px', height: '40px' });
      assertEquals(result.after, { width: '', height: '' });
      assertEquals(result.styledWidth, '50px');
      assertEquals(result.morphedBefore, { width: '64px', height: '32px' });
      assertEquals(result.morphedAfter, { width: '', height: '' });
    });

    await t.step(
      'SizedBox applies initial sizing, updates reactively, and preserves explicit style overrides',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          import { SizedBox } from "./src/layout/mod.ts";

          const defaultBox = new SizedBox();
          const sized = new SizedBox({
            width: '120px',
            height: '60px',
            content: new Div({ textContent: 'Sized content' }),
          });
          const mixed = new SizedBox({
            height: '40px',
            style: { width: '50px', backgroundColor: 'green' },
          });
          const guarded = new SizedBox({ width: '90px' });

          document.body.append(defaultBox, sized, mixed, guarded);
          (window as any).testSizedExtra = { defaultBox, sized, mixed, guarded };
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const { defaultBox, sized, mixed, guarded } = (window as any).testSizedExtra;

          const defaultState = {
            display: defaultBox.style.display,
            width: defaultBox.style.width,
            height: defaultBox.style.height,
          };

          const initialRect = sized.getBoundingClientRect();
          const initialSized = {
            display: sized.style.display,
            width: sized.style.width,
            height: sized.style.height,
            rectWidth: Math.round(initialRect.width),
            rectHeight: Math.round(initialRect.height),
            text: sized.textContent,
          };

          // Reactive prop updates
          sized.width = '180px';
          await Promise.resolve();
          const afterWidthUpdate = {
            width: sized.style.width,
            height: sized.style.height,
          };

          sized.height = '90px';
          await Promise.resolve();
          const afterHeightUpdate = {
            width: sized.style.width,
            height: sized.style.height,
          };

          // Clearing prop-owned height preserves explicit style.width and backgroundColor
          mixed.height = '';
          await Promise.resolve();
          const afterMixedClear = {
            width: mixed.style.width,
            height: mixed.style.height,
            backgroundColor: mixed.style.backgroundColor,
          };

          // Externally overwritten style.width is not wiped when width prop resets
          guarded.style.width = '75px';
          guarded.width = '';
          await Promise.resolve();
          const guardedWidth = guarded.style.width;

          return {
            defaultState,
            initialSized,
            afterWidthUpdate,
            afterHeightUpdate,
            afterMixedClear,
            guardedWidth,
          };
        });

        assertEquals(result.defaultState, { display: 'block', width: '', height: '' });
        assertEquals(result.initialSized, {
          display: 'block',
          width: '120px',
          height: '60px',
          rectWidth: 120,
          rectHeight: 60,
          text: 'Sized content',
        });
        assertEquals(result.afterWidthUpdate, { width: '180px', height: '60px' });
        assertEquals(result.afterHeightUpdate, { width: '180px', height: '90px' });
        assertEquals(result.afterMixedClear, { width: '50px', height: '', backgroundColor: 'green' });
        assertEquals(result.guardedWidth, '75px');
      },
    );

    await t.step('Padding applies initial styles, updates reactively, and preserves styles across morphs', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { Padding } from "./src/layout/mod.ts";

          class PaddingHost extends HTMLPropsMixin(HTMLElement, {
            pad: prop('12px'),
            dimmed: prop(false),
          }) {
            render() {
              return new Padding({
                dataset: { key: 'pad-box' },
                padding: this.pad,
                style: { opacity: this.dimmed ? '0.5' : '1' },
                content: new Div({ textContent: 'Padded' }),
              });
            }
          }
          PaddingHost.define('padding-morph-host');

          const defaultPadding = new Padding({
            content: new Div({ textContent: 'Default' }),
          });
          const customPadding = new Padding({
            padding: '16px',
            style: { backgroundColor: 'red' },
            content: new Div({ textContent: 'Custom' }),
          });
          const host = new PaddingHost();

          document.body.append(defaultPadding, customPadding, host);
          (window as any).testPadding = { defaultPadding, customPadding, host };
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const { defaultPadding, customPadding, host } = (window as any).testPadding;

        const defaultInitial = {
          display: defaultPadding.style.display,
          padding: defaultPadding.style.padding,
          text: defaultPadding.textContent,
        };

        const customInitial = {
          display: customPadding.style.display,
          padding: customPadding.style.padding,
          computedPaddingTop: getComputedStyle(customPadding).paddingTop,
          backgroundColor: customPadding.style.backgroundColor,
        };

        // Reactive update
        customPadding.padding = '8px 24px';
        await Promise.resolve();
        const afterUpdate = {
          display: customPadding.style.display,
          padding: customPadding.style.padding,
          backgroundColor: customPadding.style.backgroundColor,
        };

        // Clear padding prop
        customPadding.padding = '';
        await Promise.resolve();
        const afterClear = {
          display: customPadding.style.display,
          padding: customPadding.style.padding,
          backgroundColor: customPadding.style.backgroundColor,
        };

        // Parent style morph preserves padding; clearing padding via morph preserves opacity
        const morphed = host.querySelector('[data-key="pad-box"]') as HTMLElement;
        host.dimmed = true;
        await Promise.resolve();
        const afterStyleMorph = {
          sameNode: host.querySelector('[data-key="pad-box"]') === morphed,
          display: morphed.style.display,
          padding: morphed.style.padding,
          opacity: morphed.style.opacity,
        };

        host.pad = '';
        await Promise.resolve();
        await Promise.resolve();
        const afterMorphClear = {
          display: morphed.style.display,
          padding: morphed.style.padding,
          opacity: morphed.style.opacity,
        };

        return {
          defaultInitial,
          customInitial,
          afterUpdate,
          afterClear,
          afterStyleMorph,
          afterMorphClear,
        };
      });

      assertEquals(result.defaultInitial, {
        display: 'block',
        padding: '0px',
        text: 'Default',
      });
      assertEquals(result.customInitial, {
        display: 'block',
        padding: '16px',
        computedPaddingTop: '16px',
        backgroundColor: 'red',
      });
      assertEquals(result.afterUpdate, {
        display: 'block',
        padding: '8px 24px',
        backgroundColor: 'red',
      });
      assertEquals(result.afterClear, {
        display: 'block',
        padding: '',
        backgroundColor: 'red',
      });
      assertEquals(result.afterStyleMorph, {
        sameNode: true,
        display: 'block',
        padding: '12px',
        opacity: '0.5',
      });
      assertEquals(result.afterMorphClear, {
        display: 'block',
        padding: '',
        opacity: '0.5',
      });
    });

    await t.step(
      'Expanded applies flex styles, expands proportionally, updates reactively, and preserves styles',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          import { Expanded } from "./src/layout/mod.ts";

          class ExpandedHost extends HTMLPropsMixin(HTMLElement, {
            weight: prop(2),
            dimmed: prop(false),
          }) {
            render() {
              return new Row({
                style: { width: '400px' },
                content: [
                  new Expanded({
                    dataset: { key: 'exp-a' },
                    flex: this.weight,
                    style: { opacity: this.dimmed ? '0.5' : '1' },
                    content: new Div({ textContent: 'A' }),
                  }),
                  new Expanded({
                    dataset: { key: 'exp-b' },
                    content: new Div({ textContent: 'B' }),
                  }),
                ],
              });
            }
          }
          ExpandedHost.define('expanded-morph-host');

          const standalone = new Expanded({
            style: { backgroundColor: 'blue' },
            content: new Div({ textContent: 'Solo' }),
          });
          const host = new ExpandedHost();

          document.body.append(standalone, host);
          (window as any).testExpanded = { standalone, host };
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const { standalone, host } = (window as any).testExpanded;

          const standaloneInitial = {
            display: standalone.style.display,
            minWidth: standalone.style.minWidth,
            minHeight: standalone.style.minHeight,
            flexGrow: standalone.style.flexGrow,
            backgroundColor: standalone.style.backgroundColor,
          };

          // Reactive prop update on standalone
          standalone.flex = 4;
          await Promise.resolve();
          const standaloneUpdated = {
            display: standalone.style.display,
            minWidth: standalone.style.minWidth,
            minHeight: standalone.style.minHeight,
            flexGrow: standalone.style.flexGrow,
            backgroundColor: standalone.style.backgroundColor,
          };

          const expA = host.querySelector('[data-key="exp-a"]') as HTMLElement;
          const expB = host.querySelector('[data-key="exp-b"]') as HTMLElement;

          const initialWidths = {
            flexA: expA.style.flexGrow,
            flexB: expB.style.flexGrow,
            widthA: Math.round(expA.getBoundingClientRect().width),
            widthB: Math.round(expB.getBoundingClientRect().width),
          };

          // Parent style morph preserves flex and default layout styles
          host.dimmed = true;
          await Promise.resolve();
          const afterStyleMorph = {
            sameNode: host.querySelector('[data-key="exp-a"]') === expA,
            display: expA.style.display,
            minWidth: expA.style.minWidth,
            minHeight: expA.style.minHeight,
            flexGrow: expA.style.flexGrow,
            opacity: expA.style.opacity,
          };

          // Update flex weight to 3 (3:1 split of 400px -> 300px / 100px)
          host.weight = 3;
          await Promise.resolve();
          await Promise.resolve();
          const updatedWidths = {
            flexA: expA.style.flexGrow,
            widthA: Math.round(expA.getBoundingClientRect().width),
            widthB: Math.round(expB.getBoundingClientRect().width),
            opacity: expA.style.opacity,
          };

          return {
            standaloneInitial,
            standaloneUpdated,
            initialWidths,
            afterStyleMorph,
            updatedWidths,
          };
        });

        assertEquals(result.standaloneInitial, {
          display: 'flex',
          minWidth: '0px',
          minHeight: '0px',
          flexGrow: '1',
          backgroundColor: 'blue',
        });
        assertEquals(result.standaloneUpdated, {
          display: 'flex',
          minWidth: '0px',
          minHeight: '0px',
          flexGrow: '4',
          backgroundColor: 'blue',
        });
        assertEquals(result.initialWidths.flexA, '2');
        assertEquals(result.initialWidths.flexB, '1');
        assertEquals(result.initialWidths.widthA > result.initialWidths.widthB, true);
        assertEquals(result.afterStyleMorph, {
          sameNode: true,
          display: 'flex',
          minWidth: '0px',
          minHeight: '0px',
          flexGrow: '2',
          opacity: '0.5',
        });
        assertEquals(result.updatedWidths, {
          flexA: '3',
          widthA: 300,
          widthB: 100,
          opacity: '0.5',
        });
      },
    );

    await t.step('Grid applies initial styles, updates reactively, clears props, and preserves styles', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { Grid } from "./src/layout/mod.ts";

          class GridHost extends HTMLPropsMixin(HTMLElement, {
            cols: prop('100px 200px'),
            gap: prop('10px'),
            dimmed: prop(false),
          }) {
            render() {
              return new Grid({
                dataset: { key: 'grid-box' },
                columns: this.cols,
                rows: '40px',
                gap: this.gap,
                style: { opacity: this.dimmed ? '0.5' : '1' },
                content: [
                  new Div({ dataset: { cell: '1' }, textContent: 'One' }),
                  new Div({ dataset: { cell: '2' }, textContent: 'Two' }),
                ],
              });
            }
          }
          GridHost.define('grid-morph-host');

          const defaultGrid = new Grid();
          const customGrid = new Grid({
            columns: '100px 200px',
            rows: '40px 60px',
            gap: '12px',
            style: { backgroundColor: 'yellow' },
            content: [
              new Div({ dataset: { cell: 'a' }, textContent: 'A' }),
              new Div({ dataset: { cell: 'b' }, textContent: 'B' }),
            ],
          });
          const host = new GridHost();

          document.body.append(defaultGrid, customGrid, host);
          (window as any).testGrid = { defaultGrid, customGrid, host };
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const { defaultGrid, customGrid, host } = (window as any).testGrid;

        const defaultInitial = {
          display: defaultGrid.style.display,
          columns: defaultGrid.style.gridTemplateColumns,
          rows: defaultGrid.style.gridTemplateRows,
          gap: defaultGrid.style.gap,
        };

        const cellA = customGrid.querySelector('[data-cell="a"]') as HTMLElement;
        const cellB = customGrid.querySelector('[data-cell="b"]') as HTMLElement;
        const rectA = cellA.getBoundingClientRect();
        const rectB = cellB.getBoundingClientRect();

        const customInitial = {
          display: customGrid.style.display,
          columns: customGrid.style.gridTemplateColumns,
          rows: customGrid.style.gridTemplateRows,
          gap: customGrid.style.gap,
          backgroundColor: customGrid.style.backgroundColor,
          cellAWidth: Math.round(rectA.width),
          cellBWidth: Math.round(rectB.width),
          cellBToRightOfA: rectB.left > rectA.right,
        };

        // Reactive prop updates
        customGrid.columns = '1fr 1fr 1fr';
        customGrid.rows = '50px';
        customGrid.gap = '16px';
        await Promise.resolve();
        const afterUpdate = {
          display: customGrid.style.display,
          columns: customGrid.style.gridTemplateColumns,
          rows: customGrid.style.gridTemplateRows,
          gap: customGrid.style.gap,
          backgroundColor: customGrid.style.backgroundColor,
        };

        // Clear props to empty strings
        customGrid.columns = '';
        customGrid.rows = '';
        customGrid.gap = '';
        await Promise.resolve();
        const afterClear = {
          display: customGrid.style.display,
          columns: customGrid.style.gridTemplateColumns,
          rows: customGrid.style.gridTemplateRows,
          gap: customGrid.style.gap,
          backgroundColor: customGrid.style.backgroundColor,
        };

        // Parent style morph preserves grid props; prop morph updates on same node
        const morphed = host.querySelector('[data-key="grid-box"]') as HTMLElement;
        host.dimmed = true;
        await Promise.resolve();
        const afterStyleMorph = {
          sameNode: host.querySelector('[data-key="grid-box"]') === morphed,
          display: morphed.style.display,
          columns: morphed.style.gridTemplateColumns,
          rows: morphed.style.gridTemplateRows,
          gap: morphed.style.gap,
          opacity: morphed.style.opacity,
        };

        host.cols = '150px 150px';
        host.gap = '20px';
        await Promise.resolve();
        await Promise.resolve();
        const afterPropMorph = {
          sameNode: host.querySelector('[data-key="grid-box"]') === morphed,
          columns: morphed.style.gridTemplateColumns,
          gap: morphed.style.gap,
          opacity: morphed.style.opacity,
        };

        return {
          defaultInitial,
          customInitial,
          afterUpdate,
          afterClear,
          afterStyleMorph,
          afterPropMorph,
        };
      });

      assertEquals(result.defaultInitial, {
        display: 'grid',
        columns: '1fr',
        rows: 'auto',
        gap: '0px',
      });
      assertEquals(result.customInitial, {
        display: 'grid',
        columns: '100px 200px',
        rows: '40px 60px',
        gap: '12px',
        backgroundColor: 'yellow',
        cellAWidth: 100,
        cellBWidth: 200,
        cellBToRightOfA: true,
      });
      assertEquals(result.afterUpdate, {
        display: 'grid',
        columns: '1fr 1fr 1fr',
        rows: '50px',
        gap: '16px',
        backgroundColor: 'yellow',
      });
      assertEquals(result.afterClear, {
        display: 'grid',
        columns: '',
        rows: '',
        gap: '',
        backgroundColor: 'yellow',
      });
      assertEquals(result.afterStyleMorph, {
        sameNode: true,
        display: 'grid',
        columns: '100px 200px',
        rows: '40px',
        gap: '10px',
        opacity: '0.5',
      });
      assertEquals(result.afterPropMorph, {
        sameNode: true,
        columns: '150px 150px',
        gap: '20px',
        opacity: '0.5',
      });
    });

    await t.step('MediaQuery updates on resize', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { MediaQuery } from "./src/layout/mod.ts";
          (window as any).MediaQuery = MediaQuery;
        `,
      });

      // Set to desktop size and check
      await ctx.page.setViewportSize({ width: 1024, height: 768 });

      // Trigger resize event
      await ctx.page.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
      });

      // Small delay for resize handler
      await new Promise((r) => setTimeout(r, 50));

      const desktopResult = await ctx.page.evaluate(() => {
        const MQ = (window as any).MediaQuery;
        return {
          isDesktop: MQ.isDesktop(),
          isMobile: MQ.isMobile(),
        };
      });

      assertEquals(desktopResult.isDesktop, true);
      assertEquals(desktopResult.isMobile, false);

      // Change to mobile size
      await ctx.page.setViewportSize({ width: 500, height: 800 });

      await ctx.page.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
      });

      await new Promise((r) => setTimeout(r, 50));

      const mobileResult = await ctx.page.evaluate(() => {
        const MQ = (window as any).MediaQuery;
        return {
          isDesktop: MQ.isDesktop(),
          isMobile: MQ.isMobile(),
        };
      });

      assertEquals(mobileResult.isDesktop, false);
      assertEquals(mobileResult.isMobile, true);
    });

    await t.step('Responsive renders correct child based on viewport', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { Responsive } from "./src/layout/mod.ts";

          const mobile = document.createElement('div');
          mobile.id = 'mobile';
          mobile.textContent = 'Mobile View';

          const desktop = document.createElement('div');
          desktop.id = 'desktop';
          desktop.textContent = 'Desktop View';

          const responsive = new Responsive({
            mobile,
            desktop,
          });

          document.body.appendChild(responsive);
          (window as any).testResponsive = responsive;
        `,
      });

      // Set to mobile viewport
      await ctx.page.setViewportSize({ width: 500, height: 800 });
      await ctx.page.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
      });
      await new Promise((r) => setTimeout(r, 50));

      const mobileChild = await ctx.page.evaluate(() => {
        const responsive = (window as any).testResponsive;
        return responsive.firstElementChild?.id;
      });

      assertEquals(mobileChild, 'mobile');

      // Set to desktop viewport
      await ctx.page.setViewportSize({ width: 1200, height: 800 });
      await ctx.page.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
      });
      await new Promise((r) => setTimeout(r, 50));

      const desktopChild = await ctx.page.evaluate(() => {
        const responsive = (window as any).testResponsive;
        return responsive.firstElementChild?.id;
      });

      assertEquals(desktopChild, 'desktop');
    });

    await t.step('LayoutBuilder provides constraints via ResizeObserver', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { LayoutBuilder } from "./src/layout/mod.ts";

          (window as any).capturedConstraints = null;

          const builder = new LayoutBuilder({
            builder: (constraints: any) => {
              (window as any).capturedConstraints = constraints;
              const div = document.createElement('div');
              div.textContent = \`\${constraints.width}x\${constraints.height}\`;
              return div;
            },
          });

          document.body.appendChild(builder);
          (window as any).testBuilder = builder;
        `,
      });

      // Wait for ResizeObserver to fire
      await new Promise((r) => setTimeout(r, 100));

      const result = await ctx.page.evaluate(() => {
        const constraints = (window as any).capturedConstraints;
        return constraints
          ? {
            hasConstraints: true,
            // Just check that we got numeric dimensions
            hasWidth: typeof constraints.width === 'number' && constraints.width > 0,
            hasHeight: typeof constraints.height === 'number' && constraints.height >= 0,
          }
          : {
            hasConstraints: false,
            hasWidth: false,
            hasHeight: false,
          };
      });

      assertEquals(result.hasConstraints, true);
      // ResizeObserver should capture some dimensions (actual values depend on viewport)
      assertEquals(result.hasWidth, true);
    });

    await t.step('MediaQuery coalesces resize signal updates into a single reactive pass', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { MediaQuery } from "./src/layout/mod.ts";

          let effectRuns = 0;
          const effectSnapshots: Array<{ width: number; height: number; dpr: number }> = [];

          effect(() => {
            effectRuns++;
            effectSnapshots.push({
              width: MediaQuery.width(),
              height: MediaQuery.height(),
              dpr: MediaQuery.devicePixelRatio(),
            });
          });

          let componentRenders = 0;
          const renderSnapshots: Array<{ width: number; height: number; dpr: number }> = [];

          class ViewportDisplay extends HTMLPropsMixin(HTMLElement) {
            render() {
              componentRenders++;
              const snapshot = {
                width: MediaQuery.width(),
                height: MediaQuery.height(),
                dpr: MediaQuery.devicePixelRatio(),
              };
              renderSnapshots.push(snapshot);
              return document.createTextNode(\`\${snapshot.width}x\${snapshot.height}@\${snapshot.dpr}\`);
            }
          }
          ViewportDisplay.define('viewport-display-batch-test');

          const display = new ViewportDisplay();
          document.body.appendChild(display);

          (window as any).display = display;
          (window as any).resetTracking = () => {
            effectRuns = 0;
            effectSnapshots.length = 0;
            componentRenders = 0;
            renderSnapshots.length = 0;
          };
          (window as any).getTracking = () => ({
            effectRuns,
            effectSnapshots: [...effectSnapshots],
            componentRenders,
            renderSnapshots: [...renderSnapshots],
            text: display.textContent,
          });
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        (window as any).resetTracking();

        // Update innerWidth, innerHeight, and devicePixelRatio simultaneously, then dispatch resize
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 640 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 });
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
        window.dispatchEvent(new Event('resize'));

        const syncTracking = (window as any).getTracking();
        await Promise.resolve();
        const flushedTracking = (window as any).getTracking();

        return { syncTracking, flushedTracking };
      });

      assertEquals(result.syncTracking.effectRuns, 1, 'Batched resize should trigger raw effect exactly once');
      assertEquals(result.syncTracking.effectSnapshots, [{ width: 640, height: 480, dpr: 2 }]);
      assertEquals(result.flushedTracking.componentRenders, 1, 'Component should render exactly once per resize');
      assertEquals(result.flushedTracking.renderSnapshots, [{ width: 640, height: 480, dpr: 2 }]);
      assertEquals(result.flushedTracking.text, '640x480@2');
    });

    await t.step('LayoutBuilder coalesces ResizeObserver width and height updates into a single render', async () => {
      await loadTestPage(ctx.page, {
        code: `
          import { LayoutBuilder } from "./src/layout/mod.ts";

          let buildCount = 0;
          const snapshots: Array<{ width: number; height: number }> = [];

          const wrapper = document.createElement('div');
          wrapper.style.width = '200px';
          wrapper.style.height = '100px';

          const builder = new LayoutBuilder({
            builder: (constraints: { width: number; height: number }) => {
              buildCount++;
              snapshots.push({ width: constraints.width, height: constraints.height });
              const div = document.createElement('div');
              div.textContent = \`\${constraints.width}x\${constraints.height}\`;
              return div;
            },
          });

          wrapper.appendChild(builder);
          document.body.appendChild(wrapper);

          (window as any).wrapper = wrapper;
          (window as any).builder = builder;
          (window as any).resetBuilderTracking = () => {
            buildCount = 0;
            snapshots.length = 0;
          };
          (window as any).getBuilderTracking = () => ({
            buildCount,
            snapshots: [...snapshots],
            text: builder.textContent,
          });
        `,
      });

      // Wait for initial ResizeObserver delivery
      await ctx.page.waitForFunction(() => (window as any).builder.textContent === '200x100');

      // Reset tracking, then resize both width and height together
      await ctx.page.evaluate(() => {
        (window as any).resetBuilderTracking();
        const wrapper = (window as any).wrapper as HTMLElement;
        wrapper.style.width = '360px';
        wrapper.style.height = '220px';
      });

      await ctx.page.waitForFunction(() => (window as any).builder.textContent === '360x220');

      const result = await ctx.page.evaluate(() => (window as any).getBuilderTracking());
      assertEquals(result.buildCount, 1, 'LayoutBuilder should render once when both width and height change');
      assertEquals(result.snapshots, [{ width: 360, height: 220 }]);
      assertEquals(result.text, '360x220');
    });

    // Cleanup
    await teardownBrowser(ctx);
  },
});
