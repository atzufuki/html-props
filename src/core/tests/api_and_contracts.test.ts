/**
 * Core API Surface, Prop Branding, Attribute Reflection & Event Prop Tests (Playwright)
 *
 * Covers the v1 core contracts established in issue #58:
 * 1. Curated public exports in `src/core/mod.ts` (no internal PropsController leak)
 * 2. Symbol-branded `prop()` descriptors and unified `isPropConfig` checks
 * 3. Lowercase default attribute reflection (`attribute: true`) + explicit custom overrides
 * 4. Leak-free `{ event }` prop listener registration, replacement, morphing, and cleanup
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import * as Core from '../mod.ts';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Core API & Contract Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    // =========================================================================
    // 1. Public API surface (Deno runtime check)
    // =========================================================================

    await t.step('src/core/mod.ts exposes only curated v1 runtime exports', () => {
      const exportKeys = Object.keys(Core).sort();
      assertEquals(exportKeys, ['HTMLPropsMixin', 'createRef', 'prop', 'ref']);

      const coreRecord = Core as Record<string, unknown>;
      assertEquals('PropsController' in coreRecord, false);
      assertEquals('PROPS_CONTROLLER' in coreRecord, false);
      assertEquals('HTML_PROPS_MIXIN' in coreRecord, false);
      assertEquals('PROP_BRAND' in coreRecord, false);
      assertEquals('isPropConfig' in coreRecord, false);
      assertEquals('reconcile' in coreRecord, false);
      assertEquals('morphNode' in coreRecord, false);
    });

    await t.step('prop() attaches shared symbol brand without polluting enumerable string keys', () => {
      const brand = Symbol.for('html-props:prop');
      const descriptor = Core.prop('hello', { attribute: true });

      assertEquals((descriptor as unknown as Record<PropertyKey, unknown>)[brand], true);
      assertEquals(Object.keys(descriptor).sort(), ['attribute', 'default']);
      assertEquals(JSON.stringify(descriptor), JSON.stringify({ default: 'hello', attribute: true }));
    });

    await t.step(
      'StyleProp accepts CSS custom properties (--*) on mixin defaults, constructor props, and HTMLProps',
      () => {
        const customStyle: Core.StyleProp = {
          color: 'navy',
          '--accent': 'rebeccapurple',
          '--optional': undefined,
        };
        const divProps: Core.HTMLProps<HTMLDivElement> = {
          style: { '--surface': 'white', display: 'block' },
        };
        // Type-level verification for HTMLPropsMixin default style and constructor style
        const _verifyMixinTypes = () => {
          class StyledEl extends Core.HTMLPropsMixin(HTMLElement, {
            style: { '--accent': 'rebeccapurple', display: 'flex' },
          }) {}
          return new StyledEl({ style: { '--accent': 'crimson', color: 'white' } });
        };
        assertEquals(typeof customStyle, 'object');
        assertEquals(typeof divProps, 'object');
        assertEquals(typeof _verifyMixinTypes, 'function');
      },
    );

    ctx = await setupBrowser();

    // =========================================================================
    // 2. Branded prop() & unified isPropConfig (no false positives on plain objects)
    // =========================================================================

    await t.step(
      'plain default objects with type/default/attribute keys are not misclassified as PropConfig',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class PlainDefaultEl extends HTMLPropsMixin(HTMLElement, {
            dataset: { type: 'card', default: 'yes', attribute: 'custom' },
            title: 'Card Title',
          }) {}

          PlainDefaultEl.define('plain-default-el');
          const el = new PlainDefaultEl();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).observed = PlainDefaultEl.observedAttributes;
        `,
        });

        const result = await ctx.page.evaluate(() => {
          const el = (window as any).testElement;
          return {
            observed: (window as any).observed,
            dataType: el.dataset.type,
            dataDefault: el.dataset.default,
            dataAttribute: el.dataset.attribute,
            title: el.title,
          };
        });

        assertEquals(result.observed, []);
        assertEquals(result.dataType, 'card');
        assertEquals(result.dataDefault, 'yes');
        assertEquals(result.dataAttribute, 'custom');
        assertEquals(result.title, 'Card Title');
      },
    );

    await t.step(
      'subclass can override custom prop default with a plain object containing type/default keys',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class BaseCard extends HTMLPropsMixin(HTMLElement, {
            meta: prop<{ type: string; default: string }>({ type: 'base', default: 'initial' }),
            onlyDefault: prop<{ default: string }>({ default: 'first' }),
          }) {
            render() {
              return [\`\${this.meta.type}:\${this.meta.default}|\${this.onlyDefault.default}\`];
            }
          }

          class SubCard extends HTMLPropsMixin(BaseCard, {
            meta: { type: 'sub', default: 'overridden' },
            onlyDefault: { default: 'second' },
          }) {}

          BaseCard.define('base-brand-card');
          SubCard.define('sub-brand-card');

          const sub = new SubCard();
          document.body.appendChild(sub);
          (window as any).subCard = sub;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const sub = (window as any).subCard;
          const initialText = sub.textContent;
          const initialMeta = sub.meta;
          const initialOnlyDefault = sub.onlyDefault;

          // Verify reactivity is preserved (still a signal-backed custom prop)
          sub.meta = { type: 'updated', default: 'next' };
          sub.onlyDefault = { default: 'third' };
          await Promise.resolve();

          return {
            initialText,
            initialMeta,
            initialOnlyDefault,
            updatedText: sub.textContent,
          };
        });

        assertEquals(result.initialMeta, { type: 'sub', default: 'overridden' });
        assertEquals(result.initialOnlyDefault, { default: 'second' });
        assertEquals(result.initialText, 'sub:overridden|second');
        assertEquals(result.updatedText, 'updated:next|third');
      },
    );

    // =========================================================================
    // 3. Attribute reflection: lowercase default + explicit custom override
    // =========================================================================

    await t.step('attribute: true reflects using lowercase name and attribute: string uses custom name', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class AttrReflectEl extends HTMLPropsMixin(HTMLElement, {
            myCamelProp: prop('initial', { attribute: true }),
            isEnabled: prop(false, { attribute: true }),
            customNameProp: prop('alpha', { attribute: 'custom-name' }),
          }) {
            render() {
              return [\`\${this.myCamelProp}:\${this.isEnabled}:\${this.customNameProp}\`];
            }
          }

          AttrReflectEl.define('attr-reflect-el');
          const el = new AttrReflectEl();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).observed = AttrReflectEl.observedAttributes;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const observed = (window as any).observed;

        // Initial reflection
        const initial = {
          camelLower: el.getAttribute('mycamelprop'),
          camelKebab: el.getAttribute('my-camel-prop'),
          hasEnabledLower: el.hasAttribute('isenabled'),
          customAttr: el.getAttribute('custom-name'),
        };

        // Prop -> attribute reflection
        el.myCamelProp = 'updated';
        el.isEnabled = true;
        el.customNameProp = 'beta';
        const afterPropWrite = {
          camelLower: el.getAttribute('mycamelprop'),
          camelKebab: el.getAttribute('my-camel-prop'),
          hasEnabledLower: el.hasAttribute('isenabled'),
          hasEnabledKebab: el.hasAttribute('is-enabled'),
          customAttr: el.getAttribute('custom-name'),
        };

        // Attribute -> prop reflection
        el.setAttribute('mycamelprop', 'from-attr');
        el.removeAttribute('isenabled');
        el.setAttribute('custom-name', 'gamma');
        await Promise.resolve();
        const afterAttrWrite = {
          myCamelProp: el.myCamelProp,
          isEnabled: el.isEnabled,
          customNameProp: el.customNameProp,
          text: el.textContent,
        };

        return { observed, initial, afterPropWrite, afterAttrWrite };
      });

      assertEquals(result.observed, ['mycamelprop', 'isenabled', 'custom-name']);
      assertEquals(result.initial, {
        camelLower: 'initial',
        camelKebab: null,
        hasEnabledLower: false,
        customAttr: 'alpha',
      });
      assertEquals(result.afterPropWrite, {
        camelLower: 'updated',
        camelKebab: null,
        hasEnabledLower: true,
        hasEnabledKebab: false,
        customAttr: 'beta',
      });
      assertEquals(result.afterAttrWrite, {
        myCamelProp: 'from-attr',
        isEnabled: false,
        customNameProp: 'gamma',
        text: 'from-attr:false:gamma',
      });
    });

    // =========================================================================
    // 4. Event prop semantics & leak-free listener management
    // =========================================================================

    await t.step('multiple props sharing the same event name all fire and clean up without leaking', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class MultiEventEl extends HTMLPropsMixin(HTMLElement, {
            onFirst: prop<((e: Event) => void) | undefined>(undefined, { event: 'shared-event' }),
            onSecond: prop<((e: Event) => void) | undefined>(undefined, { event: 'shared-event' }),
          }) {
            render() {
              return [];
            }
          }

          MultiEventEl.define('multi-event-el');

          let firstCalls = 0;
          let secondCalls = 0;

          const el = new MultiEventEl({
            onFirst: () => { firstCalls++; },
            onSecond: () => { secondCalls++; },
          });

          // Before connect: listeners must not be active
          el.dispatchEvent(new Event('shared-event'));
          const beforeConnect = { firstCalls, secondCalls };

          // Connect: both listeners active
          document.body.appendChild(el);
          el.dispatchEvent(new Event('shared-event'));
          const afterConnect = { firstCalls, secondCalls };

          // Disconnect: BOTH listeners must be removed (no leaked first listener)
          document.body.removeChild(el);
          el.dispatchEvent(new Event('shared-event'));
          const afterDisconnect = { firstCalls, secondCalls };

          // Reconnect twice across cycles: must still fire once per dispatch (no duplicates)
          document.body.appendChild(el);
          document.body.removeChild(el);
          document.body.appendChild(el);
          el.dispatchEvent(new Event('shared-event'));
          const afterReconnect = { firstCalls, secondCalls };

          // Clear only onFirst: must remove only onFirst and NOT dispatch a spurious event
          el.onFirst = undefined;
          const afterClearFirst = { firstCalls, secondCalls };
          el.dispatchEvent(new Event('shared-event'));
          const afterSecondOnly = { firstCalls, secondCalls };

          (window as any).result = {
            beforeConnect,
            afterConnect,
            afterDisconnect,
            afterReconnect,
            afterClearFirst,
            afterSecondOnly,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.beforeConnect, { firstCalls: 0, secondCalls: 0 });
      assertEquals(result.afterConnect, { firstCalls: 1, secondCalls: 1 });
      assertEquals(result.afterDisconnect, { firstCalls: 1, secondCalls: 1 });
      assertEquals(result.afterReconnect, { firstCalls: 2, secondCalls: 2 });
      assertEquals(result.afterClearFirst, { firstCalls: 2, secondCalls: 2 });
      assertEquals(result.afterSecondOnly, { firstCalls: 2, secondCalls: 3 });
    });

    await t.step('data prop and listener prop sharing the same event name work together without leaking', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DualEventEl extends HTMLPropsMixin(HTMLElement, {
            count: prop(0, { event: 'change' }),
            onChange: prop<((e: CustomEvent<number>) => void) | undefined>(undefined, { event: 'change' }),
          }) {
            render() {
              return [\`Count: \${this.count}\`];
            }
          }

          DualEventEl.define('dual-event-el');

          const received: number[] = [];
          const el = new DualEventEl({
            onChange: (e) => { received.push(e.detail); },
          });

          document.body.appendChild(el);
          el.count = 1;
          el.count = 2;

          document.body.removeChild(el);
          el.count = 3;

          document.body.appendChild(el);
          el.count = 4;

          (window as any).received = received;
        `,
      });

      const received = await ctx.page.evaluate(() => (window as any).received);
      assertEquals(received, [1, 2, 4]);
    });

    await t.step('clearing a listener prop does not dispatch a spurious CustomEvent', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class ClearEventEl extends HTMLPropsMixin(HTMLElement, {
            onNotify: prop<((e: Event) => void) | undefined>(undefined, { event: 'notify' }),
          }) {
            render() {
              return [];
            }
          }

          ClearEventEl.define('clear-event-el');

          let externalCount = 0;
          const el = new ClearEventEl({
            onNotify: () => {},
          });
          el.addEventListener('notify', () => { externalCount++; });
          document.body.appendChild(el);

          el.onNotify = undefined;
          el.onNotify = null as any;

          (window as any).externalCount = externalCount;
        `,
      });

      const externalCount = await ctx.page.evaluate(() => (window as any).externalCount);
      assertEquals(externalCount, 0);
    });

    await t.step('morphing updates and clears event prop listeners cleanly', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class EventChild extends HTMLPropsMixin(HTMLElement, {
            onPing: prop<((e: Event) => void) | undefined>(undefined, { event: 'ping' }),
          }) {
            render() {
              return ['child'];
            }
          }
          EventChild.define('event-morph-child');

          const log: string[] = [];

          class EventParent extends HTMLPropsMixin(HTMLElement, {
            mode: prop<'a' | 'b' | 'none'>('a'),
          }) {
            render() {
              if (this.mode === 'a') {
                return new EventChild({
                  dataset: { key: 'c' },
                  onPing: () => log.push('a'),
                });
              }
              if (this.mode === 'b') {
                return new EventChild({
                  dataset: { key: 'c' },
                  onPing: () => log.push('b'),
                });
              }
              return new EventChild({
                dataset: { key: 'c' },
              });
            }
          }
          EventParent.define('event-morph-parent');

          const parent = new EventParent();
          document.body.appendChild(parent);
          const child = parent.querySelector("[data-key='c']")!;
          (window as any).testParent = parent;
          (window as any).testChild = child;
          (window as any).testLog = log;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const parent = (window as any).testParent;
        const child = (window as any).testChild;
        const log = (window as any).testLog;

        child.dispatchEvent(new Event('ping'));

        parent.mode = 'b';
        await Promise.resolve();
        const sameNodeAfterB = parent.querySelector("[data-key='c']") === child;
        child.dispatchEvent(new Event('ping'));

        parent.mode = 'none';
        await Promise.resolve();
        const sameNodeAfterNone = parent.querySelector("[data-key='c']") === child;
        child.dispatchEvent(new Event('ping'));

        return { log, sameNodeAfterB, sameNodeAfterNone };
      });
      assertEquals(result.sameNodeAfterB, true);
      assertEquals(result.sameNodeAfterNone, true);
      assertEquals(result.log, ['a', 'b']);
    });

    await teardownBrowser(ctx);
  },
});
