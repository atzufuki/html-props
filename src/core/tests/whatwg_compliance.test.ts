/**
 * WHATWG Web Standards Compliance Tests (Playwright)
 *
 * Covers issue #70:
 * 1. Deferring DOM-mutating applyProps() from constructor() to connectedCallback() (WHATWG HTML §4.13.2)
 *    + reconciler reading props directly from unconnected managed throwaway nodes
 * 2. Preserving native `content` properties on HTMLTemplateElement and HTMLMetaElement
 * 3. Closed Shadow DOM (`attachShadow({ mode: 'closed' })` / `static shadowRootOptions`) rendering, reconciliation, clearing, and slotting
 * 4. Standard lazy property upgrade (preserving pre-upgrade own properties)
 * 5. Preserving inherited `Base.observedAttributes` (deduplicated)
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'WHATWG Web Standards Compliance Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    ctx = await setupBrowser();

    // =========================================================================
    // 1. Constructor attribute deferral (WHATWG HTML §4.13.2)
    // =========================================================================

    await t.step(
      'document.createElement() and innerHTML succeed without NotSupportedError for default DOM props and layout elements',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
            import { Center } from './src/layout/mod.ts';

            class DefaultAttrsEl extends HTMLPropsMixin(HTMLElement, {
              style: { color: 'blue', padding: '4px' },
              className: 'default-cls',
              tabIndex: 0,
              dataset: { role: 'widget' },
              hidden: true,
              count: prop(42),
            }) {}
            DefaultAttrsEl.define('whatwg-default-attrs');

            // 1. document.createElement() must not throw NotSupportedError and must have zero attributes pre-connect
            const created = document.createElement('whatwg-default-attrs') as any;
            const createdAttrsBeforeConnect = created.attributes.length;
            const createdCountBeforeConnect = created.count;

            document.body.appendChild(created);
            const createdAfterConnect = {
              color: created.style.color,
              padding: created.style.padding,
              className: created.className,
              tabIndex: created.tabIndex,
              role: created.dataset.role,
              hidden: created.hidden,
              count: created.count,
            };

            // 2. HTML parser via innerHTML must not throw NotSupportedError
            const host = document.createElement('div');
            host.innerHTML = '<whatwg-default-attrs></whatwg-default-attrs><layout-row></layout-row><layout-column></layout-column><layout-center></layout-center><layout-container></layout-container>';
            document.body.appendChild(host);

            const parsedDefault = host.querySelector('whatwg-default-attrs') as any;
            const parsedRow = host.querySelector('layout-row') as HTMLElement;
            const parsedCol = host.querySelector('layout-column') as HTMLElement;
            const parsedCenter = host.querySelector('layout-center') as HTMLElement;
            const parsedContainer = host.querySelector('layout-container') as HTMLElement;

            // 3. document.createElement('layout-row') directly
            const createdRow = document.createElement('layout-row') as HTMLElement;
            const createdRowAttrsBeforeConnect = createdRow.attributes.length;
            document.body.appendChild(createdRow);

            // Reference Center so it stays bundled and defined
            void Center;

            (window as any).result = {
              createdAttrsBeforeConnect,
              createdCountBeforeConnect,
              createdAfterConnect,
              parsedDefaultClass: parsedDefault.className,
              parsedDefaultColor: parsedDefault.style.color,
              parsedDefaultRole: parsedDefault.dataset.role,
              parsedDefaultTabIndex: parsedDefault.tabIndex,
              parsedDefaultHidden: parsedDefault.hidden,
              parsedRowDisplay: parsedRow.style.display,
              parsedRowDir: parsedRow.style.flexDirection,
              parsedColDisplay: parsedCol.style.display,
              parsedColDir: parsedCol.style.flexDirection,
              parsedCenterDisplay: parsedCenter.style.display,
              parsedContainerDisplay: parsedContainer.style.display,
              createdRowAttrsBeforeConnect,
              createdRowDisplay: createdRow.style.display,
              createdRowDir: createdRow.style.flexDirection,
            };
          `,
        });

        const result = await ctx.page.evaluate(() => (window as any).result);
        assertEquals(result, {
          createdAttrsBeforeConnect: 0,
          createdCountBeforeConnect: 42,
          createdAfterConnect: {
            color: 'blue',
            padding: '4px',
            className: 'default-cls',
            tabIndex: 0,
            role: 'widget',
            hidden: true,
            count: 42,
          },
          parsedDefaultClass: 'default-cls',
          parsedDefaultColor: 'blue',
          parsedDefaultRole: 'widget',
          parsedDefaultTabIndex: 0,
          parsedDefaultHidden: true,
          parsedRowDisplay: 'flex',
          parsedRowDir: 'row',
          parsedColDisplay: 'flex',
          parsedColDir: 'column',
          parsedCenterDisplay: 'flex',
          parsedContainerDisplay: 'block',
          createdRowAttrsBeforeConnect: 0,
          createdRowDisplay: 'flex',
          createdRowDir: 'row',
        });
      },
    );

    await t.step('reconnecting an element does not clobber mutated DOM state', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class ReconnectEl extends HTMLPropsMixin(HTMLElement, {
            style: { color: 'red' },
            className: 'initial',
            tabIndex: 0,
            dataset: { state: 'init' },
          }) {}
          ReconnectEl.define('whatwg-reconnect');

          const el = new ReconnectEl();
          document.body.appendChild(el);

          // Mutate DOM state after initial connection
          el.style.color = 'green';
          el.className = 'mutated';
          el.tabIndex = -1;
          el.dataset.state = 'changed';

          // Disconnect and reconnect
          el.remove();
          document.body.appendChild(el);

          (window as any).result = {
            color: el.style.color,
            className: el.className,
            tabIndex: el.tabIndex,
            state: el.dataset.state,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result, {
        color: 'green',
        className: 'mutated',
        tabIndex: -1,
        state: 'changed',
      });
    });

    await t.step(
      'unconnected throwaway render() nodes do not mutate DOM attributes while id/key/input-type/descendant-id/static matching work',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
            import { Link, Style } from './src/built-ins/mod.ts';

            const throwawayAttrCounts: number[] = [];

            class ReconcileSuite extends HTMLPropsMixin(HTMLElement, {
              step: prop(0),
            }) {
              render() {
                const link = new Link({ rel: 'stylesheet', href: '/app.css' });
                const style = new Style({ textContent: '.box { color: red; }' });
                const idNodeA = new Div({ id: 'item-a', className: 'row', style: { color: 'red' }, textContent: \`A-\${this.step}\` });
                const idNodeB = new Div({ id: 'item-b', className: 'row', style: { color: 'blue' }, textContent: \`B-\${this.step}\` });
                const keyNode = new Div({ dataset: { key: 'k-1' }, textContent: \`K-\${this.step}\` });
                const inputNode = this.step === 0
                  ? new Input({ type: 'checkbox', checked: true })
                  : this.step === 1
                  ? new Input({ type: 'CHECKBOX', checked: false })
                  : new Input({ type: 'text', value: 'hello' });
                const wrapperA = new Div({
                  className: 'wrap',
                  content: [new Span({ id: 'desc-a', textContent: \`DA-\${this.step}\` })],
                });
                const wrapperB = new Div({
                  className: 'wrap',
                  content: [new Span({ id: 'desc-b', textContent: \`DB-\${this.step}\` })],
                });

                // Record attribute counts on freshly created unconnected nodes before reconciliation
                throwawayAttrCounts.push(
                  link.attributes.length,
                  style.attributes.length,
                  idNodeA.attributes.length,
                  keyNode.attributes.length,
                  inputNode.attributes.length,
                  wrapperA.attributes.length,
                );

                return this.step === 0
                  ? [link, style, idNodeA, idNodeB, keyNode, inputNode, wrapperA, wrapperB]
                  : [link, style, idNodeB, idNodeA, keyNode, inputNode, wrapperB, wrapperA];
              }
            }
            ReconcileSuite.define('whatwg-reconcile-suite');

            const el = new ReconcileSuite();
            document.body.appendChild(el);
            (window as any).testEl = el;
            (window as any).throwawayAttrCounts = throwawayAttrCounts;
          `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testEl as HTMLElement & { step: number };
          const throwawayAttrCounts = (window as any).throwawayAttrCounts as number[];

          const origLink = el.querySelector('link') as HTMLLinkElement;
          const origStyle = el.querySelector('style') as HTMLStyleElement;
          const origA = el.querySelector('#item-a') as HTMLElement;
          const origB = el.querySelector('#item-b') as HTMLElement;
          const origKey = el.querySelector("[data-key='k-1']") as HTMLElement;
          const origCheckbox = el.querySelector('input') as HTMLInputElement;
          const origWraps = Array.from(el.querySelectorAll('.wrap')) as HTMLElement[];
          const origWrapA = origWraps[0];
          const origWrapB = origWraps[1];

          const linkObs = new MutationObserver(() => {});
          const styleObs = new MutationObserver(() => {});
          linkObs.observe(origLink, { attributes: true, childList: true, characterData: true, subtree: true });
          styleObs.observe(origStyle, { attributes: true, childList: true, characterData: true, subtree: true });

          // Step 1: reorder id nodes and descendant-ID wrappers, keep checkbox (uppercase 'CHECKBOX')
          el.step = 1;
          await Promise.resolve();

          const step1LinkMutations = linkObs.takeRecords().length;
          const step1StyleMutations = styleObs.takeRecords().length;
          linkObs.disconnect();
          styleObs.disconnect();

          const step1Children = Array.from(el.children);
          const step1State = {
            sameLink: step1Children[0] === origLink,
            sameStyle: step1Children[1] === origStyle,
            sameBFirst: step1Children[2] === origB,
            sameASecond: step1Children[3] === origA,
            sameKey: step1Children[4] === origKey,
            sameCheckbox: step1Children[5] === origCheckbox,
            checkboxType: (step1Children[5] as HTMLInputElement).type,
            sameWrapBFirst: step1Children[6] === origWrapB,
            sameWrapASecond: step1Children[7] === origWrapA,
            textA: origA.textContent,
            textB: origB.textContent,
            step1LinkMutations,
            step1StyleMutations,
          };

          // Step 2: change input type from checkbox -> text; input MUST be replaced, not morphed
          el.step = 2;
          await Promise.resolve();
          const step2Input = el.querySelector('input') as HTMLInputElement;

          return {
            allThrowawaysHadZeroAttrs: throwawayAttrCounts.every((c) => c === 0),
            step1State,
            inputReplacedOnTypeChange: step2Input !== origCheckbox,
            step2InputType: step2Input.type,
            step2InputValue: step2Input.value,
          };
        });

        assertEquals(result.allThrowawaysHadZeroAttrs, true);
        assertEquals(result.step1State, {
          sameLink: true,
          sameStyle: true,
          sameBFirst: true,
          sameASecond: true,
          sameKey: true,
          sameCheckbox: true,
          checkboxType: 'checkbox',
          sameWrapBFirst: true,
          sameWrapASecond: true,
          textA: 'A-1',
          textB: 'B-1',
          step1LinkMutations: 0,
          step1StyleMutations: 0,
        });
        assertEquals(result.inputReplacedOnTypeChange, true);
        assertEquals(result.step2InputType, 'text');
        assertEquals(result.step2InputValue, 'hello');
      },
    );

    // =========================================================================
    // 2. Native `content` property preservation (HTMLTemplateElement / HTMLMetaElement)
    // =========================================================================

    await t.step(
      'Template and Meta preserve native content property while standard elements keep content accessor',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          import { Template } from './src/built-ins/mod.ts';

          const Meta = HTMLPropsMixin(HTMLMetaElement).define('whatwg-meta', {
            extends: 'meta',
          });

          const tpl = new Template({ innerHTML: '<p class="tpl-p">Inside Template</p>' });
          document.body.appendChild(tpl);

          const tplCreated = document.createElement('template', { is: 'html-template' }) as HTMLTemplateElement;

          const meta = new Meta({ name: 'description' });
          document.body.appendChild(meta);
          meta.content = 'A standards-compliant page';

          const div = new Div({ content: 'Declarative Div' });
          document.body.appendChild(div);
          const initialDivContent = div.content;
          div.content = 'Updated Div';

          (window as any).result = {
            tplIsTemplate: tpl instanceof HTMLTemplateElement,
            tplContentIsFragment: tpl.content instanceof DocumentFragment,
            tplInnerText: tpl.content.querySelector('.tpl-p')?.textContent ?? null,
            tplCreatedContentIsFragment: tplCreated.content instanceof DocumentFragment,
            metaIsMeta: meta instanceof HTMLMetaElement,
            metaContentProp: meta.content,
            metaContentAttr: meta.getAttribute('content'),
            metaChildNodes: meta.childNodes.length,
            initialDivContent,
            updatedDivText: div.textContent,
          };
        `,
        });

        const result = await ctx.page.evaluate(() => (window as any).result);
        assertEquals(result, {
          tplIsTemplate: true,
          tplContentIsFragment: true,
          tplInnerText: 'Inside Template',
          tplCreatedContentIsFragment: true,
          metaIsMeta: true,
          metaContentProp: 'A standards-compliant page',
          metaContentAttr: 'A standards-compliant page',
          metaChildNodes: 0,
          initialDivContent: 'Declarative Div',
          updatedDivText: 'Updated Div',
        });
      },
    );

    // =========================================================================
    // 3. Closed Shadow DOM (`attachShadow` / `static shadowRootOptions`)
    // =========================================================================

    await t.step(
      'static shadowRootOptions closed renders, reconciles, clears, and slots inside closed ShadowRoot',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class ClosedCounter extends HTMLPropsMixin(HTMLElement, {
            count: prop(1),
            visible: prop(true),
          }) {
            static shadowRootOptions: ShadowRootInit = { mode: 'closed' };
            spanRef = ref<HTMLSpanElement>();
            slotRef = ref<HTMLSlotElement>();

            render() {
              if (!this.visible) return null;
              return [
                new Span({
                  ref: this.spanRef,
                  dataset: { key: 'counter' },
                  textContent: \`Count: \${this.count}\`,
                }),
                document.createElement('slot'),
              ];
            }
          }
          ClosedCounter.define('whatwg-closed-counter');

          // Multi-level subclass inheriting static shadowRootOptions must not attachShadow twice
          class SubClosedCounter extends HTMLPropsMixin(ClosedCounter, {
            extra: prop('sub'),
          }) {}
          SubClosedCounter.define('whatwg-sub-closed-counter');

          class ClosedWrapperHost extends HTMLPropsMixin(HTMLElement, {
            withSlotted: prop(true),
          }) {
            render() {
              return new ClosedCounter(
                this.withSlotted
                  ? { dataset: { key: 'c' }, content: [new Span({ textContent: 'Slotted' })] }
                  : { dataset: { key: 'c' } },
              );
            }
          }
          ClosedWrapperHost.define('whatwg-closed-wrapper-host');

          const el = new ClosedCounter();
          document.body.appendChild(el);

          const sub = new SubClosedCounter();
          document.body.appendChild(sub);

          const host = new ClosedWrapperHost();
          document.body.appendChild(host);

          (window as any).testData = { el, sub, host };
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const { el, sub, host } = (window as any).testData;
          const span = el.spanRef.current as HTMLSpanElement;
          const root = span?.getRootNode() as ShadowRoot;

          const initial = {
            publicShadowRootIsNull: el.shadowRoot === null,
            lightDomCount: el.childNodes.length,
            rootIsShadowRoot: root instanceof ShadowRoot,
            rootMode: root?.mode,
            rootHostMatches: root?.host === el,
            spanText: span?.textContent,
            rootChildCount: root?.childNodes.length,
          };

          // Reconcile update inside closed shadow root
          el.count = 2;
          await Promise.resolve();
          const afterUpdate = {
            sameSpan: el.spanRef.current === span,
            spanText: span.textContent,
            lightDomCount: el.childNodes.length,
            publicShadowRootIsNull: el.shadowRoot === null,
          };

          // Clear render() -> closed shadow root clears, Light DOM stays untouched
          el.visible = false;
          await Promise.resolve();
          const afterClear = {
            spanDisconnected: !span.isConnected,
            rootChildCount: root.childNodes.length,
            lightDomCount: el.childNodes.length,
          };

          // Restore render()
          el.visible = true;
          el.count = 3;
          await Promise.resolve();
          const afterRestore = {
            rootChildCount: root.childNodes.length,
            newSpanText: el.spanRef.current?.textContent,
            lightDomCount: el.childNodes.length,
          };

          // Subclass with inherited closed shadow root
          const subSpan = sub.spanRef.current as HTMLSpanElement;
          const subRoot = subSpan?.getRootNode() as ShadowRoot;
          const subState = {
            publicShadowRootIsNull: sub.shadowRoot === null,
            rootIsShadowRoot: subRoot instanceof ShadowRoot,
            rootMode: subRoot?.mode,
            lightDomCount: sub.childNodes.length,
            text: subSpan?.textContent,
          };

          // Slotted Light DOM content with closed shadow root: omitting content clears Light DOM only
          const nestedClosed = host.firstElementChild as any;
          const nestedSpan = nestedClosed.spanRef.current as HTMLSpanElement;
          const nestedLightBefore = nestedClosed.childNodes.length;
          host.withSlotted = false;
          await Promise.resolve();
          const nestedLightAfter = nestedClosed.childNodes.length;
          const nestedShadowPreserved = nestedSpan.isConnected && nestedSpan.textContent === 'Count: 1';

          return {
            initial,
            afterUpdate,
            afterClear,
            afterRestore,
            subState,
            nestedLightBefore,
            nestedLightAfter,
            nestedShadowPreserved,
          };
        });

        assertEquals(result.initial, {
          publicShadowRootIsNull: true,
          lightDomCount: 0,
          rootIsShadowRoot: true,
          rootMode: 'closed',
          rootHostMatches: true,
          spanText: 'Count: 1',
          rootChildCount: 2,
        });
        assertEquals(result.afterUpdate, {
          sameSpan: true,
          spanText: 'Count: 2',
          lightDomCount: 0,
          publicShadowRootIsNull: true,
        });
        assertEquals(result.afterClear, {
          spanDisconnected: true,
          rootChildCount: 0,
          lightDomCount: 0,
        });
        assertEquals(result.afterRestore, {
          rootChildCount: 2,
          newSpanText: 'Count: 3',
          lightDomCount: 0,
        });
        assertEquals(result.subState, {
          publicShadowRootIsNull: true,
          rootIsShadowRoot: true,
          rootMode: 'closed',
          lightDomCount: 0,
          text: 'Count: 1',
        });
        assertEquals(result.nestedLightBefore, 1);
        assertEquals(result.nestedLightAfter, 0);
        assertEquals(result.nestedShadowPreserved, true);
      },
    );

    await t.step(
      'closed ShadowRoot via static shadowRootOptions, constructor attachShadow, base class attachShadow, and Declarative Shadow DOM',
      async () => {
        await loadTestPage(ctx.page, {
          body: '<whatwg-dsd-el id="dsd"><template shadowrootmode="open"><span>SSR</span></template></whatwg-dsd-el>',
          code: `
          class StaticClosedEl extends HTMLPropsMixin(HTMLElement) {
            static shadowRootOptions: ShadowRootInit = { mode: 'closed' };
            spanRef = ref<HTMLSpanElement>();
            render() {
              return new Span({ ref: this.spanRef, textContent: 'Static Closed' });
            }
          }
          StaticClosedEl.define('whatwg-static-closed');

          class CtorClosedEl extends HTMLPropsMixin(HTMLElement) {
            spanRef = ref<HTMLSpanElement>();
            constructor(props?: any) {
              super(props);
              this.attachShadow({ mode: 'closed', delegatesFocus: true });
            }
            render() {
              return new Span({ ref: this.spanRef, textContent: 'Ctor Closed' });
            }
          }
          CtorClosedEl.define('whatwg-ctor-closed');

          class NativeClosedBase extends HTMLElement {
            constructor() {
              super();
              this.attachShadow({ mode: 'closed' });
            }
          }
          class WrappedClosedBase extends HTMLPropsMixin(NativeClosedBase) {
            spanRef = ref<HTMLSpanElement>();
            render() {
              return new Span({ ref: this.spanRef, textContent: 'Base Closed' });
            }
          }
          WrappedClosedBase.define('whatwg-base-closed');

          class DsdEl extends HTMLPropsMixin(HTMLElement) {
            static shadowRootOptions: ShadowRootInit = { mode: 'open' };
            render() {
              return new Span({ textContent: 'Hydrated DSD' });
            }
          }
          DsdEl.define('whatwg-dsd-el');

          const s = new StaticClosedEl();
          document.body.appendChild(s);

          const c = new CtorClosedEl();
          document.body.appendChild(c);

          const b = new WrappedClosedBase();
          document.body.appendChild(b);

          const dsd = document.getElementById('dsd') as HTMLElement;

          const sRoot = s.spanRef.current?.getRootNode() as ShadowRoot;
          const cRoot = c.spanRef.current?.getRootNode() as ShadowRoot;
          const bRoot = b.spanRef.current?.getRootNode() as ShadowRoot;

          (window as any).result = {
            staticNull: s.shadowRoot === null,
            staticMode: sRoot?.mode,
            staticText: s.spanRef.current?.textContent,
            staticLightCount: s.childNodes.length,
            ctorNull: c.shadowRoot === null,
            ctorMode: cRoot?.mode,
            ctorDelegatesFocus: cRoot?.delegatesFocus,
            ctorText: c.spanRef.current?.textContent,
            ctorLightCount: c.childNodes.length,
            baseNull: b.shadowRoot === null,
            baseMode: bRoot?.mode,
            baseText: b.spanRef.current?.textContent,
            baseLightCount: b.childNodes.length,
            dsdHasOpenShadow: dsd.shadowRoot !== null && dsd.shadowRoot.mode === 'open',
            dsdText: dsd.shadowRoot?.textContent,
            dsdLightCount: dsd.childNodes.length,
          };
        `,
        });

        const result = await ctx.page.evaluate(() => (window as any).result);
        assertEquals(result, {
          staticNull: true,
          staticMode: 'closed',
          staticText: 'Static Closed',
          staticLightCount: 0,
          ctorNull: true,
          ctorMode: 'closed',
          ctorDelegatesFocus: true,
          ctorText: 'Ctor Closed',
          ctorLightCount: 0,
          baseNull: true,
          baseMode: 'closed',
          baseText: 'Base Closed',
          baseLightCount: 0,
          dsdHasOpenShadow: true,
          dsdText: 'Hydrated DSD',
          dsdLightCount: 0,
        });
      },
    );

    // =========================================================================
    // 4. Standard lazy property upgrade (pre-upgrade own properties)
    // =========================================================================

    await t.step(
      'pre-upgrade own properties set before customElements.define() are preserved after upgrade',
      async () => {
        await loadTestPage(ctx.page, {
          body: '<whatwg-lazy-el id="lazy-1"></whatwg-lazy-el><whatwg-lazy-sub id="lazy-sub"></whatwg-lazy-sub>',
          code: `
          const el = document.getElementById('lazy-1') as any;
          const sub = document.getElementById('lazy-sub') as any;

          let preUpgradeEvents = 0;
          let pingCount = 0;

          // Set own properties BEFORE customElements.define() runs
          el.count = 5;
          el.label = '';
          el.enabled = false;
          el.data = null;
          el.meta = { id: 99 };
          el.onPing = () => { pingCount++; };

          // Listen for change event to verify upgrade does not fire a spurious change event
          el.addEventListener('count-change', () => { preUpgradeEvents++; });

          // Also set pre-upgrade props on multi-level subclass element
          sub.count = 12;
          sub.extra = 'pre-extra';

          class LazyEl extends HTMLPropsMixin(HTMLElement, {
            count: prop(0, { attribute: true, event: 'count-change' }),
            label: prop('default'),
            enabled: prop(true),
            data: prop<Record<string, number> | null>({ a: 1 }),
            meta: prop<Record<string, number> | null>(null),
            untouched: prop('kept-default'),
            onPing: prop<(() => void) | undefined>(undefined, { event: 'ping' }),
          }) {
            render() {
              return new Span({ textContent: \`\${this.count}:\${this.label}:\${this.enabled}:\${this.untouched}\` });
            }
          }
          LazyEl.define('whatwg-lazy-el');

          class LazySubEl extends HTMLPropsMixin(LazyEl, {
            extra: prop('default-extra'),
          }) {
            render() {
              return new Span({ textContent: \`\${this.count}:\${this.extra}\` });
            }
          }
          LazySubEl.define('whatwg-lazy-sub');

          // Verify constructor props still override base class own properties
          class BaseWithField extends HTMLElement {
            count = 77;
          }
          class OverrideCtorEl extends HTMLPropsMixin(BaseWithField, {
            count: prop(0),
          }) {}
          OverrideCtorEl.define('whatwg-override-ctor');
          const ctorOverride = new OverrideCtorEl({ count: 100 });
          const ctorDefaultFromBase = new OverrideCtorEl();

          (window as any).testData = {
            el,
            sub,
            ctorOverride,
            ctorDefaultFromBase,
            getPreUpgradeEvents: () => preUpgradeEvents,
            getPingCount: () => pingCount,
          };
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const { el, sub, ctorOverride, ctorDefaultFromBase, getPreUpgradeEvents, getPingCount } =
            (window as any).testData;

          const afterUpgrade = {
            count: el.count,
            countAttr: el.getAttribute('count'),
            label: el.label,
            enabled: el.enabled,
            data: el.data,
            meta: el.meta,
            untouched: el.untouched,
            renderedText: el.textContent,
            spuriousEventsDuringUpgrade: getPreUpgradeEvents(),
            subCount: sub.count,
            subExtra: sub.extra,
            subText: sub.textContent,
            ctorOverrideCount: ctorOverride.count,
            ctorBaseFieldCount: ctorDefaultFromBase.count,
          };

          // Verify reactivity & event listener work after upgrade
          el.dispatchEvent(new Event('ping'));
          el.count = 8;
          await Promise.resolve();

          return {
            afterUpgrade,
            pingCount: getPingCount(),
            countAfterUpdate: el.count,
            countAttrAfterUpdate: el.getAttribute('count'),
            textAfterUpdate: el.textContent,
            eventsAfterUpdate: getPreUpgradeEvents(),
          };
        });

        assertEquals(result.afterUpgrade, {
          count: 5,
          countAttr: '5',
          label: '',
          enabled: false,
          data: null,
          meta: { id: 99 },
          untouched: 'kept-default',
          renderedText: '5::false:kept-default',
          spuriousEventsDuringUpgrade: 0,
          subCount: 12,
          subExtra: 'pre-extra',
          subText: '12:pre-extra',
          ctorOverrideCount: 100,
          ctorBaseFieldCount: 77,
        });
        assertEquals(result.pingCount, 1);
        assertEquals(result.countAfterUpdate, 8);
        assertEquals(result.countAttrAfterUpdate, '8');
        assertEquals(result.textAfterUpdate, '8::false:kept-default');
        assertEquals(result.eventsAfterUpdate, 1);
      },
    );

    // =========================================================================
    // 5. Inherited `Base.observedAttributes` preservation
    // =========================================================================

    await t.step(
      'observedAttributes merges and deduplicates Base.observedAttributes with mixin attributes',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          const baseAttrChanges: Array<[string, string | null, string | null]> = [];

          class ThirdPartyBase extends HTMLElement {
            static get observedAttributes() {
              return ['theme', 'shared-attr'];
            }

            attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null) {
              baseAttrChanges.push([name, oldVal, newVal]);
            }
          }

          class WrappedThirdParty extends HTMLPropsMixin(ThirdPartyBase, {
            sharedAttr: prop('init', { attribute: 'shared-attr' }),
            count: prop(0, { attribute: true }),
          }) {}
          WrappedThirdParty.define('whatwg-wrapped-third-party');

          class ExtendedWrapped extends HTMLPropsMixin(WrappedThirdParty, {
            label: prop('a', { attribute: 'custom-label' }),
          }) {}
          ExtendedWrapped.define('whatwg-extended-wrapped');

          const el = new ExtendedWrapped();
          document.body.appendChild(el);

          el.setAttribute('theme', 'dark');
          el.setAttribute('shared-attr', 'updated');
          el.setAttribute('count', '7');
          el.setAttribute('custom-label', 'hello');

          (window as any).result = {
            wrappedObserved: WrappedThirdParty.observedAttributes,
            extendedObserved: ExtendedWrapped.observedAttributes,
            baseAttrChanges,
            sharedAttrProp: el.sharedAttr,
            countProp: el.count,
            labelProp: el.label,
          };
        `,
        });

        const result = await ctx.page.evaluate(() => (window as any).result);
        assertEquals(result.wrappedObserved, ['theme', 'shared-attr', 'count']);
        assertEquals(result.extendedObserved, ['theme', 'shared-attr', 'count', 'custom-label']);
        assertEquals(result.baseAttrChanges, [
          ['shared-attr', null, 'init'],
          ['count', null, '0'],
          ['custom-label', null, 'a'],
          ['theme', null, 'dark'],
          ['shared-attr', 'init', 'updated'],
          ['count', '0', '7'],
          ['custom-label', 'a', 'hello'],
        ]);
        assertEquals(result.sharedAttrProp, 'updated');
        assertEquals(result.countProp, 7);
        assertEquals(result.labelProp, 'hello');
      },
    );

    await teardownBrowser(ctx);
  },
});
