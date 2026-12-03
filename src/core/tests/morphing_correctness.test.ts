/**
 * Morphing & Lifecycle Correctness Tests (Playwright)
 *
 * Covers:
 * 1. Null / undefined / empty render() and content clearing
 * 2. Stale prop, event handler, and dataset cleanup on morph
 * 3. Avoiding redundant double-renders and updating controller.props on morph
 * 4. mountedCallback() race condition on synchronous disconnect / reconnect
 * 5. Safe ref lifecycle on morph, removal, and transfer across elements
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Morphing & Lifecycle Correctness Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    ctx = await setupBrowser();

    // =========================================================================
    // 1. Null / undefined / empty render() and content clearing
    // =========================================================================

    await t.step('render() transitioning to null, undefined, or [] clears previous DOM', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class ToggleRender extends HTMLPropsMixin(HTMLElement, {
            mode: prop<'node' | 'null' | 'undefined' | 'empty' | 'zero'>('node'),
          }) {
            render() {
              if (this.mode === 'node') {
                return new Div({ textContent: 'Visible' });
              }
              if (this.mode === 'null') {
                return null;
              }
              if (this.mode === 'undefined') {
                return undefined;
              }
              if (this.mode === 'empty') {
                return [];
              }
              return 0;
            }
          }
          ToggleRender.define('toggle-render-clear');

          const el = new ToggleRender();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const initial = { childCount: el.childNodes.length, text: el.textContent };

        el.mode = 'null';
        await Promise.resolve();
        const afterNull = { childCount: el.childNodes.length, text: el.textContent };

        el.mode = 'node';
        await Promise.resolve();
        const afterRestore1 = { childCount: el.childNodes.length, text: el.textContent };

        el.mode = 'undefined';
        await Promise.resolve();
        const afterUndefined = { childCount: el.childNodes.length, text: el.textContent };

        el.mode = 'node';
        await Promise.resolve();
        el.mode = 'empty';
        await Promise.resolve();
        const afterEmpty = { childCount: el.childNodes.length, text: el.textContent };

        el.mode = 'zero';
        await Promise.resolve();
        const afterZero = { childCount: el.childNodes.length, text: el.textContent };

        return { initial, afterNull, afterRestore1, afterUndefined, afterEmpty, afterZero };
      });

      assertEquals(result.initial, { childCount: 1, text: 'Visible' });
      assertEquals(result.afterNull, { childCount: 0, text: '' });
      assertEquals(result.afterRestore1, { childCount: 1, text: 'Visible' });
      assertEquals(result.afterUndefined, { childCount: 0, text: '' });
      assertEquals(result.afterEmpty, { childCount: 0, text: '' });
      assertEquals(result.afterZero, { childCount: 1, text: '0' });
    });

    await t.step('render() starting with null, mounting node, then returning null clears DOM', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DelayedRender extends HTMLPropsMixin(HTMLElement, {
            show: prop(false),
          }) {
            render() {
              return this.show ? new Span({ textContent: 'Shown' }) : null;
            }
          }
          DelayedRender.define('delayed-render-clear');

          const el = new DelayedRender();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const step0 = { childCount: el.childNodes.length, text: el.textContent };

        el.show = true;
        await Promise.resolve();
        const step1 = { childCount: el.childNodes.length, text: el.textContent };

        el.show = false;
        await Promise.resolve();
        const step2 = { childCount: el.childNodes.length, text: el.textContent };

        return { step0, step1, step2 };
      });

      assertEquals(result.step0, { childCount: 0, text: '' });
      assertEquals(result.step1, { childCount: 1, text: 'Shown' });
      assertEquals(result.step2, { childCount: 0, text: '' });
    });

    await t.step('morphNode() clears children when content becomes null, undefined, [], or omitted', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class ContentHost extends HTMLPropsMixin(HTMLElement, {
            mode: prop<'filled' | 'null' | 'undefined' | 'empty' | 'omitted' | 'zero'>('filled'),
          }) {
            render() {
              if (this.mode === 'filled') {
                return new Div({
                  dataset: { key: 'box' },
                  content: [new Span({ textContent: 'Child A' }), new Span({ textContent: 'Child B' })],
                });
              }
              if (this.mode === 'null') {
                return new Div({ dataset: { key: 'box' }, content: null });
              }
              if (this.mode === 'undefined') {
                return new Div({ dataset: { key: 'box' }, content: undefined });
              }
              if (this.mode === 'empty') {
                return new Div({ dataset: { key: 'box' }, content: [] });
              }
              if (this.mode === 'omitted') {
                return new Div({ dataset: { key: 'box' } });
              }
              return new Div({ dataset: { key: 'box' }, content: 0 });
            }
          }
          ContentHost.define('content-host-clear');

          const el = new ContentHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const box = el.firstElementChild as HTMLElement;
        const read = () => ({
          sameNode: el.firstElementChild === box,
          count: box.childNodes.length,
          text: box.textContent,
        });

        const filled = read();
        el.mode = 'null';
        await Promise.resolve();
        const afterNull = read();

        el.mode = 'filled';
        await Promise.resolve();
        el.mode = 'undefined';
        await Promise.resolve();
        const afterUndefined = read();

        el.mode = 'filled';
        await Promise.resolve();
        el.mode = 'empty';
        await Promise.resolve();
        const afterEmpty = read();

        el.mode = 'filled';
        await Promise.resolve();
        el.mode = 'omitted';
        await Promise.resolve();
        const afterOmitted = read();

        el.mode = 'zero';
        await Promise.resolve();
        const afterZero = read();

        return { filled, afterNull, afterUndefined, afterEmpty, afterOmitted, afterZero };
      });

      assertEquals(result.filled, { sameNode: true, count: 2, text: 'Child AChild B' });
      assertEquals(result.afterNull, { sameNode: true, count: 0, text: '' });
      assertEquals(result.afterUndefined, { sameNode: true, count: 0, text: '' });
      assertEquals(result.afterEmpty, { sameNode: true, count: 0, text: '' });
      assertEquals(result.afterOmitted, { sameNode: true, count: 0, text: '' });
      assertEquals(result.afterZero, { sameNode: true, count: 1, text: '0' });
    });

    await t.step('content setter clears children when set to null, undefined, or []', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class Box extends HTMLPropsMixin(HTMLElement) {}
          Box.define('box-setter-clear');

          const el = new Box({ content: [new Span({ textContent: 'Hello' })] });
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const el = (window as any).testElement;
        const initial = el.childNodes.length;

        el.content = null;
        const afterNull = el.childNodes.length;

        el.content = 'Again';
        el.content = undefined;
        const afterUndefined = el.childNodes.length;

        el.content = 'Again';
        el.content = [];
        const afterEmpty = el.childNodes.length;

        return { initial, afterNull, afterUndefined, afterEmpty };
      });

      assertEquals(result, { initial: 1, afterNull: 0, afterUndefined: 0, afterEmpty: 0 });
    });

    await t.step(
      'side-effect-only render() layout components preserve Light DOM content across prop updates',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          const col = new Column({
            gap: '8px',
            content: [new Span({ textContent: 'Item 1' }), new Span({ textContent: 'Item 2' })],
          });
          document.body.appendChild(col);
          (window as any).testCol = col;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const col = (window as any).testCol;
          const initialCount = col.children.length;

          col.gap = '16px';
          await Promise.resolve();
          const afterFirstUpdate = { count: col.children.length, gap: col.style.gap };

          col.gap = '24px';
          await Promise.resolve();
          const afterSecondUpdate = { count: col.children.length, gap: col.style.gap, text: col.textContent };

          return { initialCount, afterFirstUpdate, afterSecondUpdate };
        });

        assertEquals(result.initialCount, 2);
        assertEquals(result.afterFirstUpdate, { count: 2, gap: '16px' });
        assertEquals(result.afterSecondUpdate, { count: 2, gap: '24px', text: 'Item 1Item 2' });
      },
    );

    // =========================================================================
    // 2. Stale prop, event handler, and dataset cleanup on morph
    // =========================================================================

    await t.step(
      'omitted rest props (className, disabled, title, tabIndex, maxLength, ariaLabel) are cleared on morph',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class PropsCleanupHost extends HTMLPropsMixin(HTMLElement, {
            active: prop(true),
          }) {
            render() {
              return [
                new Div(
                  this.active
                    ? {
                      dataset: { key: 'div' },
                      className: 'active highlight',
                      title: 'Tooltip',
                      tabIndex: 0,
                      hidden: true,
                      ariaLabel: 'Info box',
                    }
                    : { dataset: { key: 'div' } },
                ),
                new Button(
                  this.active
                    ? { dataset: { key: 'btn' }, disabled: true, type: 'button', textContent: 'Go' }
                    : { dataset: { key: 'btn' }, textContent: 'Go' },
                ),
                new Input(
                  this.active
                    ? { dataset: { key: 'inp' }, placeholder: 'Type here', maxLength: 10, required: true }
                    : { dataset: { key: 'inp' } },
                ),
              ];
            }
          }
          PropsCleanupHost.define('props-cleanup-host');

          const el = new PropsCleanupHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const div = el.querySelector("[data-key='div']") as HTMLDivElement;
          const btn = el.querySelector("[data-key='btn']") as HTMLButtonElement;
          const inp = el.querySelector("[data-key='inp']") as HTMLInputElement;

          const before = {
            className: div.className,
            title: div.title,
            tabIndex: div.tabIndex,
            hidden: div.hidden,
            ariaLabel: div.getAttribute('aria-label'),
            disabled: btn.disabled,
            btnType: btn.type,
            placeholder: inp.placeholder,
            maxLength: inp.maxLength,
            required: inp.required,
          };

          el.active = false;
          await Promise.resolve();

          const after = {
            sameNodes: el.querySelector("[data-key='div']") === div &&
              el.querySelector("[data-key='btn']") === btn &&
              el.querySelector("[data-key='inp']") === inp,
            className: div.className,
            hasClassAttr: div.hasAttribute('class'),
            title: div.title,
            hasTitleAttr: div.hasAttribute('title'),
            tabIndex: div.tabIndex,
            hasTabIndexAttr: div.hasAttribute('tabindex'),
            hidden: div.hidden,
            hasHiddenAttr: div.hasAttribute('hidden'),
            ariaLabel: div.getAttribute('aria-label'),
            disabled: btn.disabled,
            hasDisabledAttr: btn.hasAttribute('disabled'),
            btnType: btn.type,
            placeholder: inp.placeholder,
            maxLength: inp.maxLength,
            required: inp.required,
          };

          return { before, after };
        });

        assertEquals(result.before, {
          className: 'active highlight',
          title: 'Tooltip',
          tabIndex: 0,
          hidden: true,
          ariaLabel: 'Info box',
          disabled: true,
          btnType: 'button',
          placeholder: 'Type here',
          maxLength: 10,
          required: true,
        });

        assertEquals(result.after, {
          sameNodes: true,
          className: '',
          hasClassAttr: false,
          title: '',
          hasTitleAttr: false,
          tabIndex: -1,
          hasTabIndexAttr: false,
          hidden: false,
          hasHiddenAttr: false,
          ariaLabel: null,
          disabled: false,
          hasDisabledAttr: false,
          btnType: 'submit',
          placeholder: '',
          maxLength: -1,
          required: false,
        });
      },
    );

    await t.step('omitted event handlers are cleared on morph', async () => {
      await loadTestPage(ctx.page, {
        code: `
          let clicks = 0;

          class EventCleanupHost extends HTMLPropsMixin(HTMLElement, {
            clickable: prop(true),
          }) {
            render() {
              return new Button(
                this.clickable
                  ? {
                    dataset: { key: 'action' },
                    textContent: 'Click',
                    onclick: () => {
                      clicks++;
                    },
                  }
                  : {
                    dataset: { key: 'action' },
                    textContent: 'Disabled click',
                  },
              );
            }
          }
          EventCleanupHost.define('event-cleanup-host');

          const el = new EventCleanupHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).getClicks = () => clicks;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const btn = el.querySelector('button') as HTMLButtonElement;

        btn.click();
        const afterFirstClick = (window as any).getClicks();

        el.clickable = false;
        await Promise.resolve();
        const onclickAfterMorph = btn.onclick;
        btn.click();
        const afterDisabledClick = (window as any).getClicks();

        return {
          sameButton: el.querySelector('button') === btn,
          afterFirstClick,
          onclickAfterMorph,
          afterDisabledClick,
        };
      });

      assertEquals(result, {
        sameButton: true,
        afterFirstClick: 1,
        onclickAfterMorph: null,
        afterDisabledClick: 1,
      });
    });

    await t.step('omitted and undefined dataset entries are removed on morph', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DatasetCleanupHost extends HTMLPropsMixin(HTMLElement, {
            step: prop(0),
          }) {
            render() {
              if (this.step === 0) {
                return new Div({
                  id: 'ds-target',
                  dataset: { status: 'active', role: 'primary', extra: 'yes' },
                });
              }
              if (this.step === 1) {
                return new Div({
                  id: 'ds-target',
                  dataset: { status: 'idle', role: undefined },
                });
              }
              return new Div({
                id: 'ds-target',
              });
            }
          }
          DatasetCleanupHost.define('dataset-cleanup-host');

          const el = new DatasetCleanupHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const target = el.querySelector('#ds-target') as HTMLElement;

        const step0 = {
          status: target.dataset.status,
          role: target.dataset.role,
          extra: target.dataset.extra,
        };

        el.step = 1;
        await Promise.resolve();
        const step1 = {
          sameNode: el.querySelector('#ds-target') === target,
          status: target.dataset.status,
          hasRole: target.hasAttribute('data-role'),
          hasExtra: target.hasAttribute('data-extra'),
        };

        el.step = 2;
        await Promise.resolve();
        const step2 = {
          sameNode: el.querySelector('#ds-target') === target,
          hasStatus: target.hasAttribute('data-status'),
          hasRole: target.hasAttribute('data-role'),
          hasExtra: target.hasAttribute('data-extra'),
        };

        return { step0, step1, step2 };
      });

      assertEquals(result.step0, { status: 'active', role: 'primary', extra: 'yes' });
      assertEquals(result.step1, { sameNode: true, status: 'idle', hasRole: false, hasExtra: false });
      assertEquals(result.step2, { sameNode: true, hasStatus: false, hasRole: false, hasExtra: false });
    });

    await t.step('defaultProps are restored when overriding props are omitted on morph', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DefaultCard extends HTMLPropsMixin(HTMLElement, {
            title: 'Default Title',
            tabIndex: 0,
            dataset: { kind: 'card' },
          }) {}
          DefaultCard.define('default-card-morph');

          class CardHost extends HTMLPropsMixin(HTMLElement, {
            custom: prop(true),
          }) {
            render() {
              return new DefaultCard(
                this.custom
                  ? {
                    id: 'card',
                    title: 'Custom Title',
                    className: 'selected',
                    dataset: { badge: 'new' },
                  }
                  : { id: 'card' },
              );
            }
          }
          CardHost.define('card-host-morph');

          const el = new CardHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const card = el.querySelector('#card') as HTMLElement;

        const before = {
          title: card.title,
          tabIndex: card.tabIndex,
          className: card.className,
          kind: card.dataset.kind,
          badge: card.dataset.badge,
        };

        el.custom = false;
        await Promise.resolve();

        const after = {
          sameNode: el.querySelector('#card') === card,
          title: card.title,
          tabIndex: card.tabIndex,
          className: card.className,
          hasClass: card.hasAttribute('class'),
          kind: card.dataset.kind,
          hasBadge: card.hasAttribute('data-badge'),
        };

        return { before, after };
      });

      assertEquals(result.before, {
        title: 'Custom Title',
        tabIndex: 0,
        className: 'selected',
        kind: 'card',
        badge: 'new',
      });
      assertEquals(result.after, {
        sameNode: true,
        title: 'Default Title',
        tabIndex: 0,
        className: '',
        hasClass: false,
        kind: 'card',
        hasBadge: false,
      });
    });

    // =========================================================================
    // 3. No redundant double-renders and fresh controller.props in morphNode()
    // =========================================================================

    await t.step('morphNode() avoids redundant renders and double-renders on child components', async () => {
      await loadTestPage(ctx.page, {
        code: `
          let childRenderCount = 0;

          class TrackedChild extends HTMLPropsMixin(HTMLElement, {
            label: prop('initial'),
            count: prop(0),
          }) {
            render() {
              childRenderCount++;
              return new Span({ textContent: \`\${this.label}:\${this.count}\` });
            }
          }
          TrackedChild.define('tracked-child-morph');

          class TrackedParent extends HTMLPropsMixin(HTMLElement, {
            parentTick: prop(0),
            childLabel: prop('A'),
            childCount: prop(1),
          }) {
            render() {
              return new Div({
                content: [
                  new Span({ textContent: \`Tick: \${this.parentTick}\` }),
                  new TrackedChild({
                    dataset: { key: 'child' },
                    label: this.childLabel,
                    count: this.childCount,
                  }),
                ],
              });
            }
          }
          TrackedParent.define('tracked-parent-morph');

          const el = new TrackedParent();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).getChildRenderCount = () => childRenderCount;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const child = el.querySelector('tracked-child-morph') as HTMLElement;

        const initialCount = (window as any).getChildRenderCount();

        // Update unrelated parent state: child props did NOT change
        el.parentTick = 1;
        await Promise.resolve();
        const afterUnrelatedParentUpdate = (window as any).getChildRenderCount();

        // Update child prop: child should render EXACTLY ONCE (not twice!)
        el.childCount = 2;
        await Promise.resolve();
        const afterChildPropUpdate = (window as any).getChildRenderCount();
        const childTextAfterCount = child.textContent;

        // Update multiple child props together without manual batch(): still ONCE
        el.childLabel = 'B';
        el.childCount = 3;
        await Promise.resolve();
        const afterMultiPropUpdate = (window as any).getChildRenderCount();
        const childTextAfterMulti = child.textContent;

        return {
          sameChild: el.querySelector('tracked-child-morph') === child,
          initialCount,
          afterUnrelatedParentUpdate,
          afterChildPropUpdate,
          childTextAfterCount,
          afterMultiPropUpdate,
          childTextAfterMulti,
        };
      });

      assertEquals(result.sameChild, true);
      assertEquals(result.initialCount, 1, 'Child should render once on mount');
      assertEquals(
        result.afterUnrelatedParentUpdate,
        1,
        'Child should NOT re-render when its custom props did not change',
      );
      assertEquals(
        result.afterChildPropUpdate,
        2,
        'Child should render exactly once (no double-render) when prop changes',
      );
      assertEquals(result.childTextAfterCount, 'A:2');
      assertEquals(result.afterMultiPropUpdate, 3, 'Child should render once for batched multi-prop update');
      assertEquals(result.childTextAfterMulti, 'B:3');
    });

    await t.step('morphNode() updates fromController.props to latest props', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class PropsInspectHost extends HTMLPropsMixin(HTMLElement, {
            version: prop(1),
          }) {
            render() {
              return new Div({
                dataset: { key: 'target' },
                title: \`v\${this.version}\`,
                content: \`Content v\${this.version}\`,
              });
            }
          }
          PropsInspectHost.define('props-inspect-host');

          const el = new PropsInspectHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const PROPS_CONTROLLER = Symbol.for('html-props:controller');
        const el = (window as any).testElement;
        const target = el.querySelector("[data-key='target']") as any;

        const v1 = {
          controllerTitle: target[PROPS_CONTROLLER].props.title,
          contentGetter: target.content,
        };

        el.version = 2;
        await Promise.resolve();

        const v2 = {
          sameNode: el.querySelector("[data-key='target']") === target,
          controllerTitle: target[PROPS_CONTROLLER].props.title,
          contentGetter: target.content,
          textContent: target.textContent,
        };

        return { v1, v2 };
      });

      assertEquals(result.v1, { controllerTitle: 'v1', contentGetter: 'Content v1' });
      assertEquals(result.v2, {
        sameNode: true,
        controllerTitle: 'v2',
        contentGetter: 'Content v2',
        textContent: 'Content v2',
      });
    });

    // =========================================================================
    // 4. mountedCallback() race condition
    // =========================================================================

    await t.step('mountedCallback() does not fire if element disconnects before microtask runs', async () => {
      await loadTestPage(ctx.page, {
        code: `
          let mountedCalls = 0;

          class EphemeralEl extends HTMLPropsMixin(HTMLElement) {
            mountedCallback() {
              mountedCalls++;
            }
          }
          EphemeralEl.define('ephemeral-el');

          // Mount and immediately remove synchronously
          const el = new EphemeralEl();
          document.body.appendChild(el);
          document.body.removeChild(el);

          (window as any).getMountedCalls = () => mountedCalls;
        `,
      });

      // Flush microtasks
      await ctx.page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(() => resolve())));
      await ctx.page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(() => resolve())));

      const mountedCalls = await ctx.page.evaluate(() => (window as any).getMountedCalls());
      assertEquals(mountedCalls, 0, 'mountedCallback should not fire on disconnected element');
    });

    await t.step('mountedCallback() fires once when moved synchronously before microtask runs', async () => {
      await loadTestPage(ctx.page, {
        code: `
          let mountedCalls = 0;

          class MovableEl extends HTMLPropsMixin(HTMLElement) {
            mountedCallback() {
              mountedCalls++;
            }
          }
          MovableEl.define('movable-el');

          const c1 = document.createElement('div');
          const c2 = document.createElement('div');
          document.body.append(c1, c2);

          const el = new MovableEl();
          c1.appendChild(el);
          // Move synchronously to another container (disconnects + reconnects)
          c2.appendChild(el);

          (window as any).getMountedCalls = () => mountedCalls;
        `,
      });

      await ctx.page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(() => resolve())));
      await ctx.page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(() => resolve())));

      const mountedCalls = await ctx.page.evaluate(() => (window as any).getMountedCalls());
      assertEquals(mountedCalls, 1, 'mountedCallback should fire once after synchronous move');
    });

    // =========================================================================
    // 5. Safe ref lifecycle on morph and transfer
    // =========================================================================

    await t.step('changing or removing object/function refs during morph clears the old ref', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const refA = ref<HTMLElement | null>(null);
          const refB = ref<HTMLElement | null>(null);
          const fnALog: (HTMLElement | null)[] = [];
          const fnBLog: (HTMLElement | null)[] = [];
          const fnA = (el: HTMLElement | null) => fnALog.push(el);
          const fnB = (el: HTMLElement | null) => fnBLog.push(el);

          class RefMorphHost extends HTMLPropsMixin(HTMLElement, {
            stage: prop<'a' | 'b' | 'none'>('a'),
          }) {
            render() {
              const objRef = this.stage === 'a' ? refA : this.stage === 'b' ? refB : undefined;
              const cbRef = this.stage === 'a' ? fnA : this.stage === 'b' ? fnB : undefined;
              return [
                new Div({ dataset: { key: 'obj' }, ref: objRef }),
                new Span({ dataset: { key: 'cb' }, ref: cbRef }),
              ];
            }
          }
          RefMorphHost.define('ref-morph-host');

          const el = new RefMorphHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).refs = { refA, refB, fnALog, fnBLog };
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const { refA, refB, fnALog, fnBLog } = (window as any).refs;
        const div = el.querySelector("[data-key='obj']");
        const span = el.querySelector("[data-key='cb']");

        const stageA = {
          refAIsDiv: refA.current === div,
          refBIsNull: refB.current === null,
          fnALogLen: fnALog.length,
          fnALastIsSpan: fnALog[fnALog.length - 1] === span,
        };

        el.stage = 'b';
        await Promise.resolve();
        const stageB = {
          refAIsNull: refA.current === null,
          refBIsDiv: refB.current === div,
          fnALogLen: fnALog.length,
          fnALastIsNull: fnALog[fnALog.length - 1] === null,
          fnBLogLen: fnBLog.length,
          fnBLastIsSpan: fnBLog[fnBLog.length - 1] === span,
        };

        el.stage = 'none';
        await Promise.resolve();
        const stageNone = {
          refAIsNull: refA.current === null,
          refBIsNull: refB.current === null,
          fnBLogLen: fnBLog.length,
          fnBLastIsNull: fnBLog[fnBLog.length - 1] === null,
        };

        return { stageA, stageB, stageNone };
      });

      assertEquals(result.stageA, {
        refAIsDiv: true,
        refBIsNull: true,
        fnALogLen: 1,
        fnALastIsSpan: true,
      });
      assertEquals(result.stageB, {
        refAIsNull: true,
        refBIsDiv: true,
        fnALogLen: 2,
        fnALastIsNull: true,
        fnBLogLen: 1,
        fnBLastIsSpan: true,
      });
      assertEquals(result.stageNone, {
        refAIsNull: true,
        refBIsNull: true,
        fnBLogLen: 2,
        fnBLastIsNull: true,
      });
    });

    await t.step('disconnecting an element does not clobber a ref already transferred to another element', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const sharedRef = ref<HTMLElement | null>(null);

          const el1 = new Div({ ref: sharedRef, textContent: 'First' });
          const el2 = new Div({ ref: sharedRef, textContent: 'Second' });

          document.body.appendChild(el1);
          const afterEl1Mount = sharedRef.current === el1;

          // Transfer ref to el2 before el1 disconnects
          document.body.appendChild(el2);
          const afterEl2Mount = sharedRef.current === el2;

          // Disconnect el1: must NOT null sharedRef.current since it now points to el2
          el1.remove();
          const afterEl1Remove = sharedRef.current === el2;

          // Disconnect el2: NOW sharedRef.current should become null
          el2.remove();
          const afterEl2Remove = sharedRef.current === null;

          // Reconnect el2: sharedRef.current should be restored to el2
          document.body.appendChild(el2);
          const afterEl2Reconnect = sharedRef.current === el2;

          (window as any).result = {
            afterEl1Mount,
            afterEl2Mount,
            afterEl1Remove,
            afterEl2Remove,
            afterEl2Reconnect,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result, {
        afterEl1Mount: true,
        afterEl2Mount: true,
        afterEl1Remove: true,
        afterEl2Remove: true,
        afterEl2Reconnect: true,
      });
    });

    await t.step('transferring a shared ref between morphed siblings preserves the new target', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const sharedRef = ref<HTMLElement | null>(null);

          class SiblingRefTransfer extends HTMLPropsMixin(HTMLElement, {
            activeIdx: prop(1),
          }) {
            render() {
              // On activeIdx=1, sibling 1 has sharedRef.
              // On activeIdx=0, sibling 0 acquires sharedRef BEFORE sibling 1 is morphed to drop it.
              return [
                new Div({ dataset: { key: 's0' }, ref: this.activeIdx === 0 ? sharedRef : undefined }),
                new Div({ dataset: { key: 's1' }, ref: this.activeIdx === 1 ? sharedRef : undefined }),
              ];
            }
          }
          SiblingRefTransfer.define('sibling-ref-transfer');

          const el = new SiblingRefTransfer();
          document.body.appendChild(el);
          (window as any).testElement = el;
          (window as any).sharedRef = sharedRef;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const sharedRef = (window as any).sharedRef;
        const s0 = el.querySelector("[data-key='s0']");
        const s1 = el.querySelector("[data-key='s1']");

        const initialIsS1 = sharedRef.current === s1;

        el.activeIdx = 0;
        await Promise.resolve();
        const afterTransferIsS0 = sharedRef.current === s0;

        return { initialIsS1, afterTransferIsS0 };
      });

      assertEquals(result, { initialIsS1: true, afterTransferIsS0: true });
    });

    await t.step(
      'omitted controlled custom props reset to defaults while uncontrolled internal state is preserved',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class StatefulChild extends HTMLPropsMixin(HTMLElement, {
            label: prop('default-label'),
            internalCount: prop(0),
          }) {
            render() {
              return new Span({ textContent: \`\${this.label}:\${this.internalCount}\` });
            }
          }
          StatefulChild.define('stateful-child-reset');

          class StatefulParent extends HTMLPropsMixin(HTMLElement, {
            passLabel: prop(true),
          }) {
            render() {
              return new StatefulChild(
                this.passLabel
                  ? { dataset: { key: 'child' }, label: 'custom' }
                  : { dataset: { key: 'child' } },
              );
            }
          }
          StatefulParent.define('stateful-parent-reset');

          const el = new StatefulParent();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const child = el.querySelector('stateful-child-reset') as any;

          // Mutate uncontrolled internal state
          child.internalCount = 42;
          await Promise.resolve();
          const before = { label: child.label, internalCount: child.internalCount, text: child.textContent };

          // Stop passing controlled 'label' prop
          el.passLabel = false;
          await Promise.resolve();
          const after = {
            sameChild: el.querySelector('stateful-child-reset') === child,
            label: child.label,
            internalCount: child.internalCount,
            text: child.textContent,
          };

          return { before, after };
        });

        assertEquals(result.before, { label: 'custom', internalCount: 42, text: 'custom:42' });
        assertEquals(result.after, {
          sameChild: true,
          label: 'default-label',
          internalCount: 42,
          text: 'default-label:42',
        });
      },
    );

    await t.step('omitted textContent and string style are cleared on morph', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DirectClearHost extends HTMLPropsMixin(HTMLElement, {
            filled: prop(true),
          }) {
            render() {
              return new Div(
                this.filled
                  ? { dataset: { key: 'box' }, textContent: 'Hello', style: 'color: red; padding: 8px;' }
                  : { dataset: { key: 'box' } },
              );
            }
          }
          DirectClearHost.define('direct-clear-host');

          const el = new DirectClearHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const box = el.querySelector("[data-key='box']") as HTMLElement;

        const before = { text: box.textContent, color: box.style.color, padding: box.style.padding };
        el.filled = false;
        await Promise.resolve();
        const after = {
          sameNode: el.querySelector("[data-key='box']") === box,
          text: box.textContent,
          color: box.style.color,
          padding: box.style.padding,
        };
        return { before, after };
      });

      assertEquals(result.before, { text: 'Hello', color: 'red', padding: '8px' });
      assertEquals(result.after, { sameNode: true, text: '', color: '', padding: '' });
    });

    await t.step('shadow DOM render() transitioning to null clears shadowRoot children', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class ShadowNullRender extends HTMLPropsMixin(HTMLElement, {
            show: prop(true),
          }) {
            static shadowRootOptions: ShadowRootInit = { mode: 'open' };
            render() {
              return this.show ? new Div({ textContent: 'Shadow Content' }) : null;
            }
          }
          ShadowNullRender.define('shadow-null-render');

          const el = new ShadowNullRender();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const before = { count: el.shadowRoot.childNodes.length, text: el.shadowRoot.textContent };
        el.show = false;
        await Promise.resolve();
        const afterNull = { count: el.shadowRoot.childNodes.length, text: el.shadowRoot.textContent };
        el.show = true;
        await Promise.resolve();
        const afterRestore = { count: el.shadowRoot.childNodes.length, text: el.shadowRoot.textContent };
        return { before, afterNull, afterRestore };
      });

      assertEquals(result.before, { count: 1, text: 'Shadow Content' });
      assertEquals(result.afterNull, { count: 0, text: '' });
      assertEquals(result.afterRestore, { count: 1, text: 'Shadow Content' });
    });

    await t.step('applyDataset coerces non-string values with String() to avoid redundant DOM writes', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DatasetCoerceHost extends HTMLPropsMixin(HTMLElement, {
            tick: prop(0),
            count: prop(42),
          }) {
            render() {
              return new Div({
                dataset: { key: 'box', count: this.count as unknown as string },
                textContent: \`tick:\${this.tick}\`,
              });
            }
          }
          DatasetCoerceHost.define('dataset-coerce-host');

          const el = new DatasetCoerceHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const box = el.querySelector("[data-key='box']") as HTMLElement;

        const initialCount = box.dataset.count;
        const obs = new MutationObserver(() => {});
        obs.observe(box, { attributes: true, attributeFilter: ['data-count'] });

        el.tick = 1;
        await Promise.resolve();
        el.tick = 2;
        await Promise.resolve();
        const unchangedMutations = obs.takeRecords().length;

        el.count = 99;
        await Promise.resolve();
        const updatedMutations = obs.takeRecords().length;
        obs.disconnect();

        return {
          initialCount,
          unchangedMutations,
          updatedMutations,
          updatedCount: box.dataset.count,
        };
      });

      assertEquals(result, {
        initialCount: '42',
        unchangedMutations: 0,
        updatedMutations: 1,
        updatedCount: '99',
      });
    });

    await t.step('setupProps uses Object.is so repeated NaN writes do not dispatch spurious events', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class NanEventEl extends HTMLPropsMixin(HTMLElement, {
            score: prop<number>(0, { event: 'score-change' }),
          }) {}
          NanEventEl.define('nan-event-el');

          const events: number[] = [];
          const el = new NanEventEl();
          el.addEventListener('score-change', (e: Event) => {
            events.push((e as CustomEvent<number>).detail);
          });
          document.body.appendChild(el);

          el.score = Number.NaN;
          el.score = Number.NaN;
          el.score = Number.NaN;
          el.score = 10;
          el.score = 10;

          (window as any).result = {
            count: events.length,
            firstIsNaN: Number.isNaN(events[0]),
            second: events[1],
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result, {
        count: 2,
        firstIsNaN: true,
        second: 10,
      });
    });

    await teardownBrowser(ctx);
  },
});
