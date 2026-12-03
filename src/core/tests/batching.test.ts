/**
 * Batching Tests (Playwright)
 *
 * Tests for batch updates and signal batching behavior.
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Batching Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    // Setup browser once for all tests
    ctx = await setupBrowser();

    await t.step('render() is called once when multiple signal props are updated via applyCustomProps', async () => {
      await loadTestPage(ctx.page, {
        code: `
          let renderCount = 0;
          let renderSnapshots = [];

          class MultiPropElement extends HTMLPropsMixin(HTMLElement, {
            variant: prop("default"),
            label: prop(""),
            value: prop(0),
          }) {
            render() {
              renderCount++;
              renderSnapshots.push({
                variant: this.variant,
                label: this.label,
                value: this.value,
              });
              return null;
            }
          }

          customElements.define("multi-prop-element", MultiPropElement);

          const el = new MultiPropElement({
            variant: "initial",
            label: "Initial Label",
            value: 100,
          });
          document.body.appendChild(el);

          // Reset counters after initial render
          renderCount = 0;
          renderSnapshots = [];

          // Create a new element with updated props - this simulates morphNode scenario
          const newEl = new MultiPropElement({
            variant: "updated",
            label: "Updated Label",
            value: 200,
          });

          // Get the controller and apply custom props
          const PROPS_CONTROLLER = Symbol.for("html-props:controller");
          const controller = el[PROPS_CONTROLLER];
          controller.applyCustomProps(newEl[PROPS_CONTROLLER].props);

          const syncRenderCount = renderCount;
          (window as any).getResult = () => ({
            syncRenderCount,
            renderCount,
            renderSnapshots,
            variant: el.variant,
            label: el.label,
            value: el.value,
          });
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).getResult());

      assertEquals(result.syncRenderCount, 0, 'render() should defer to microtask auto-flush');
      assertEquals(
        result.renderCount,
        1,
        'render() should only be called once when multiple props are updated via applyCustomProps',
      );
      assertEquals(result.variant, 'updated');
      assertEquals(result.label, 'Updated Label');
      assertEquals(result.value, 200);
    });

    await t.step('effects see complete state during applyCustomProps', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          let effectRunCount = 0;
          let effectSnapshots = [];

          class EffectTestElement extends HTMLPropsMixin(HTMLElement, {
            a: prop(0),
            b: prop(0),
            c: prop(0),
          }) {
            render() {
              return null;
            }
          }

          customElements.define("effect-test-element", EffectTestElement);

          const el = new EffectTestElement({ a: 1, b: 2, c: 3 });
          document.body.appendChild(el);

          // Set up an effect that tracks all three props
          effect(() => {
            effectRunCount++;
            effectSnapshots.push({
              a: el.a,
              b: el.b,
              c: el.c,
            });
          });

          // Reset after initial effect run
          effectRunCount = 0;
          effectSnapshots = [];

          // Apply new props
          const PROPS_CONTROLLER = Symbol.for("html-props:controller");
          const controller = el[PROPS_CONTROLLER];
          controller.applyCustomProps({ a: 10, b: 20, c: 30 });

          (window as any).result = {
            effectRunCount,
            effectSnapshots,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);

      assertEquals(
        result.effectRunCount,
        1,
        'Effect should only run once when multiple props are updated',
      );

      if (result.effectSnapshots.length > 0) {
        const lastSnapshot = result.effectSnapshots[result.effectSnapshots.length - 1];
        assertEquals(
          lastSnapshot,
          { a: 10, b: 20, c: 30 },
          'Effect should see complete updated state',
        );
      }
    });

    await t.step('render sees consistent state when props are updated', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          let renderCount = 0;
          const stateAtEachRender = [];

          class TwoPropsElement extends HTMLPropsMixin(HTMLElement, {
            x: prop(0),
            y: prop(0),
          }) {
            render() {
              renderCount++;
              stateAtEachRender.push({ x: this.x, y: this.y });
              return null;
            }
          }

          customElements.define("two-props-element", TwoPropsElement);

          const el = new TwoPropsElement({ x: 1, y: 1 });
          document.body.appendChild(el);

          // Reset after initial render
          renderCount = 0;
          stateAtEachRender.length = 0;

          // Update both props
          const PROPS_CONTROLLER = Symbol.for("html-props:controller");
          const controller = el[PROPS_CONTROLLER];
          controller.applyCustomProps({ x: 10, y: 10 });

          (window as any).getResult = () => ({
            renderCount,
            stateAtEachRender,
          });
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).getResult());

      assertEquals(result.renderCount, 1, 'Should only render once');

      if (result.stateAtEachRender.length > 0) {
        assertEquals(
          result.stateAtEachRender[0],
          { x: 10, y: 10 },
          'Render should see both props updated, not partial state',
        );
      }
    });

    await t.step('batch() from signals package works correctly', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(1);
          const b = signal(2);
          const c = signal(3);

          let effectRuns = 0;
          let snapshots = [];

          effect(() => {
            effectRuns++;
            snapshots.push({ a: a(), b: b(), c: c() });
          });

          // Reset after initial run
          effectRuns = 0;
          snapshots = [];

          // Update with batching
          batch(() => {
            a.set(10);
            b.set(20);
            c.set(30);
          });

          (window as any).result = {
            effectRuns,
            snapshots,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);

      assertEquals(result.effectRuns, 1, 'Effect should only run once with batch()');
      assertEquals(result.snapshots.length, 1, 'Should only have one snapshot');
      assertEquals(
        result.snapshots[0],
        { a: 10, b: 20, c: 30 },
        'Snapshot should have all updated values',
      );
    });

    await t.step('multiple unbatched prop writes in the same tick coalesce into one render()', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          let renderCount = 0;
          const snapshots: Array<{ a: number; b: number; c: number }> = [];

          class UnbatchedPropsEl extends HTMLPropsMixin(HTMLElement, {
            a: prop(1),
            b: prop(2),
            c: prop(3),
          }) {
            render() {
              renderCount++;
              snapshots.push({ a: this.a, b: this.b, c: this.c });
              return document.createTextNode(\`\${this.a}:\${this.b}:\${this.c}\`);
            }
          }

          UnbatchedPropsEl.define("unbatched-props-el");
          const el = new UnbatchedPropsEl();
          document.body.appendChild(el);

          (window as any).el = el;
          (window as any).resetCounters = () => {
            renderCount = 0;
            snapshots.length = 0;
          };
          (window as any).getState = () => ({
            renderCount,
            snapshots: [...snapshots],
            text: el.textContent,
          });
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).el;
        (window as any).resetCounters();

        el.a = 10;
        el.b = 20;
        el.c = 30;

        const syncState = {
          ...(window as any).getState(),
          propsNow: { a: el.a, b: el.b, c: el.c },
        };

        await Promise.resolve();

        const flushedState = (window as any).getState();
        return { syncState, flushedState };
      });

      assertEquals(result.syncState.renderCount, 0, 'Unbatched writes should not render synchronously');
      assertEquals(result.syncState.propsNow, { a: 10, b: 20, c: 30 }, 'Prop values update immediately');
      assertEquals(result.syncState.text, '1:2:3', 'DOM waits for microtask auto-flush');
      assertEquals(result.flushedState.renderCount, 1, 'All unbatched writes coalesce into one render()');
      assertEquals(result.flushedState.snapshots, [{ a: 10, b: 20, c: 30 }]);
      assertEquals(result.flushedState.text, '10:20:30');
    });

    await t.step(
      'unbatched standalone signal writes and requestUpdate() calls coalesce into one render()',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          const sigA = signal(1);
          const sigB = signal(2);
          let renderCount = 0;

          class SignalRenderEl extends HTMLPropsMixin(HTMLElement, {
            label: prop("init"),
          }) {
            render() {
              renderCount++;
              return document.createTextNode(\`\${sigA()}:\${sigB()}:\${this.label}\`);
            }
          }

          SignalRenderEl.define("signal-render-coalesce-el");
          const el = new SignalRenderEl();
          document.body.appendChild(el);

          (window as any).el = el;
          (window as any).sigA = sigA;
          (window as any).sigB = sigB;
          (window as any).resetCount = () => { renderCount = 0; };
          (window as any).getCount = () => renderCount;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).el;
          const sigA = (window as any).sigA;
          const sigB = (window as any).sigB;
          (window as any).resetCount();

          sigA.set(10);
          sigB.set(20);
          el.label = 'updated';
          el.requestUpdate();
          sigA.set(30);
          el.requestUpdate();

          const syncCount = (window as any).getCount();
          await Promise.resolve();
          const afterCount = (window as any).getCount();

          return { syncCount, afterCount, text: el.textContent };
        });

        assertEquals(result.syncCount, 0);
        assertEquals(
          result.afterCount,
          1,
          'Mixed signal writes, prop writes, and requestUpdate() coalesce into 1 render',
        );
        assertEquals(result.text, '30:20:updated');
      },
    );

    await t.step(
      'forceUpdate() remains synchronous, cancels pending microtask flush, and preserves reactivity',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          let renderCount = 0;

          class ForceUpdateEl extends HTMLPropsMixin(HTMLElement, {
            a: prop(1),
            b: prop(2),
          }) {
            render() {
              renderCount++;
              return document.createTextNode(\`\${this.a}:\${this.b}\`);
            }
          }

          ForceUpdateEl.define("force-update-sync-el");
          const el = new ForceUpdateEl();
          document.body.appendChild(el);

          (window as any).el = el;
          (window as any).resetCount = () => { renderCount = 0; };
          (window as any).getCount = () => renderCount;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).el;
          (window as any).resetCount();

          el.a = 10;
          el.b = 20;
          const beforeForce = { count: (window as any).getCount(), text: el.textContent };

          // Synchronous DOM readback via forceUpdate()
          el.forceUpdate();
          const rightAfterForce = { count: (window as any).getCount(), text: el.textContent };

          // Pending microtask flush must have been cancelled (no redundant second render)
          await Promise.resolve();
          const afterMicrotask = { count: (window as any).getCount(), text: el.textContent };

          // Subsequent reactive updates must continue to work via microtask auto-flush
          el.a = 30;
          el.b = 40;
          await Promise.resolve();
          const afterSubsequentUpdate = { count: (window as any).getCount(), text: el.textContent };

          return { beforeForce, rightAfterForce, afterMicrotask, afterSubsequentUpdate };
        });

        assertEquals(result.beforeForce, { count: 0, text: '1:2' });
        assertEquals(result.rightAfterForce, { count: 1, text: '10:20' });
        assertEquals(result.afterMicrotask, { count: 1, text: '10:20' });
        assertEquals(result.afterSubsequentUpdate, { count: 2, text: '30:40' });
      },
    );

    await t.step(
      'disconnecting before microtask flush cancels pending render and reconnecting renders latest state',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          let renderCount = 0;

          class DisconnectCancelEl extends HTMLPropsMixin(HTMLElement, {
            count: prop(0),
          }) {
            render() {
              renderCount++;
              return document.createTextNode(\`Count: \${this.count}\`);
            }
          }

          DisconnectCancelEl.define("disconnect-cancel-el");
          const el = new DisconnectCancelEl();
          document.body.appendChild(el);

          (window as any).el = el;
          (window as any).resetCount = () => { renderCount = 0; };
          (window as any).getCount = () => renderCount;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).el;
          (window as any).resetCount();

          el.count = 5;
          el.remove();
          await Promise.resolve();
          const afterDisconnectMicrotask = (window as any).getCount();

          document.body.appendChild(el);
          const afterReconnect = { count: (window as any).getCount(), text: el.textContent };

          return { afterDisconnectMicrotask, afterReconnect };
        });

        assertEquals(result.afterDisconnectMicrotask, 0, 'Disconnected element must not flush pending render');
        assertEquals(result.afterReconnect, { count: 1, text: 'Count: 5' });
      },
    );

    await t.step('cascading parent-to-child morph updates coalesce and settle in a single microtask', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          let parentRenders = 0;
          let childRenders = 0;

          class CascadeChild extends HTMLPropsMixin(HTMLElement, {
            first: prop("a"),
            second: prop("b"),
          }) {
            render() {
              childRenders++;
              return document.createTextNode(\`\${this.first}-\${this.second}\`);
            }
          }
          CascadeChild.define("cascade-batch-child");

          class CascadeParent extends HTMLPropsMixin(HTMLElement, {
            first: prop("a"),
            second: prop("b"),
          }) {
            render() {
              parentRenders++;
              return new CascadeChild({
                dataset: { key: "child" },
                first: this.first,
                second: this.second,
              });
            }
          }
          CascadeParent.define("cascade-batch-parent");

          const parent = new CascadeParent();
          document.body.appendChild(parent);

          (window as any).parentEl = parent;
          (window as any).resetCounts = () => {
            parentRenders = 0;
            childRenders = 0;
          };
          (window as any).getCounts = () => ({ parentRenders, childRenders });
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const parent = (window as any).parentEl;
        const child = parent.querySelector('cascade-batch-child') as HTMLElement;
        (window as any).resetCounts();

        parent.first = 'X';
        parent.second = 'Y';

        await Promise.resolve();

        return {
          ...(window as any).getCounts(),
          sameChild: parent.querySelector('cascade-batch-child') === child,
          childText: child.textContent,
        };
      });

      assertEquals(result, {
        parentRenders: 1,
        childRenders: 1,
        sameChild: true,
        childText: 'X-Y',
      });
    });

    // Teardown
    await teardownBrowser(ctx);
  },
});
