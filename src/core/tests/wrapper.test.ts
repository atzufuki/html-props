/**
 * Wrapper Tests (Playwright)
 *
 * Tests for HTMLPropsMixin wrapping various element types.
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Wrapper Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    // Setup browser once for all tests
    ctx = await setupBrowser();

    await t.step('wraps custom element without props config', async () => {
      await loadTestPage(ctx.page, {
        code: `
          // Create a base custom element to wrap
          class BaseElement extends HTMLElement {
            elevation = 1;
            disabled = false;
          }
          customElements.define("base-element", BaseElement);

          // Wrap without config - should use simple wrapper mode
          const Wrapped = HTMLPropsMixin(BaseElement);
          Wrapped.define("wrapped-base-element");

          const el = new Wrapped();
          document.body.appendChild(el);

          // Check constructor props API
          const el2 = new Wrapped({
            elevation: 3,
            disabled: false,
          });
          document.body.appendChild(el2);

          (window as any).el = el;
          (window as any).el2 = el2;
          (window as any).BaseElement = BaseElement;
          (window as any).Wrapped = Wrapped;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const el = (window as any).el;
        const el2 = (window as any).el2;
        const BaseElement = (window as any).BaseElement;
        const Wrapped = (window as any).Wrapped;

        const isBaseElement = el instanceof BaseElement;
        const isWrapped = el instanceof Wrapped;

        // Set property via native setter
        el.elevation = 5;
        const elevationAfter = el.elevation;

        return {
          isBaseElement,
          isWrapped,
          elevationAfter,
          el2Elevation: el2.elevation,
        };
      });

      assertEquals(result.isBaseElement, true);
      assertEquals(result.isWrapped, true);
      assertEquals(result.elevationAfter, 5);
      assertEquals(result.el2Elevation, 3);
    });

    await t.step('wraps custom element with props API', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          // Create a base custom element
          class BaseButton extends HTMLElement {
            elevation = 1;
            disabled = false;
          }
          customElements.define("base-button", BaseButton);

          // Wrap WITH custom props
          const Wrapped = HTMLPropsMixin(BaseButton, {
            label: prop("Click me"),
            count: prop(0),
          });
          Wrapped.define("wrapped-base-button");

          const el = new Wrapped({
            elevation: 2,
            disabled: false,
            label: "Submit Form",
            count: 5,
          });
          document.body.appendChild(el);

          (window as any).el = el;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const el = (window as any).el;

        const initial = {
          elevation: el.elevation,
          disabled: el.disabled,
          label: el.label,
          count: el.count,
        };

        // Update custom prop
        el.count = 10;
        const countAfter = el.count;

        // Update native prop
        el.elevation = 4;
        const elevationAfter = el.elevation;

        return { initial, countAfter, elevationAfter };
      });

      assertEquals(result.initial.elevation, 2);
      assertEquals(result.initial.disabled, false);
      assertEquals(result.initial.label, 'Submit Form');
      assertEquals(result.initial.count, 5);
      assertEquals(result.countAfter, 10);
      assertEquals(result.elevationAfter, 4);
    });

    await t.step('handles elements with null/undefined style property', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          // Simulate an element where style might be null/undefined
          class ElementWithNullStyle extends HTMLElement {
            _style = null;

            get style() {
              return this._style;
            }

            set style(value) {
              // Ignore for this test
            }
          }

          customElements.define("element-with-null-style", ElementWithNullStyle);

          const Wrapped = HTMLPropsMixin(ElementWithNullStyle);
          Wrapped.define("wrapped-null-style");

          let noError = true;
          try {
            const el = new Wrapped({
              style: { backgroundColor: "red", padding: "10px" },
            });
            document.body.appendChild(el);
            (window as any).el = el;
          } catch (e) {
            noError = false;
          }

          (window as any).noError = noError;
          (window as any).ElementWithNullStyle = ElementWithNullStyle;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const el = (window as any).el;
        const ElementWithNullStyle = (window as any).ElementWithNullStyle;
        return {
          noError: (window as any).noError,
          isInstance: el instanceof ElementWithNullStyle,
        };
      });

      assertEquals(result.noError, true);
      assertEquals(result.isInstance, true);
    });

    await t.step('handles elements with undefined dataset property', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          // Simulate element where dataset might be undefined
          class ElementWithNoDataset extends HTMLElement {
            get dataset() {
              return undefined;
            }
          }

          customElements.define("element-with-no-dataset", ElementWithNoDataset);

          const Wrapped = HTMLPropsMixin(ElementWithNoDataset);
          Wrapped.define("wrapped-no-dataset");

          let noError = true;
          try {
            const el = new Wrapped({
              dataset: { key: "value" },
            });
            document.body.appendChild(el);
            (window as any).el = el;
          } catch (e) {
            noError = false;
          }

          (window as any).noError = noError;
          (window as any).ElementWithNoDataset = ElementWithNoDataset;
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const el = (window as any).el;
        const ElementWithNoDataset = (window as any).ElementWithNoDataset;
        return {
          noError: (window as any).noError,
          isInstance: el instanceof ElementWithNoDataset,
        };
      });

      assertEquals(result.noError, true);
      assertEquals(result.isInstance, true);
    });

    await t.step('wraps real LitElement with props, reactive updates, slots, and intact lifecycle', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          import { LitElement, html } from 'lit';

          const lifecycleLog: Array<{ phase: string; changes?: Array<[string, unknown]> }> = [];
          let prematureRenderCount = 0;
          let invalidUpdateArgCount = 0;

          class LitCard extends LitElement {
            static override properties = {
              label: { type: String },
              disabled: { type: Boolean, reflect: true },
              count: { type: Number },
            };

            declare label: string;
            declare disabled: boolean;
            declare count: number;
            private _willUpdateRan = false;

            constructor() {
              super();
              this.label = 'Default';
              this.disabled = false;
              this.count = 0;
            }

            override willUpdate(changedProperties: Map<PropertyKey, unknown>) {
              this._willUpdateRan = true;
              lifecycleLog.push({
                phase: 'willUpdate',
                changes: Array.from(changedProperties.entries()).map(([k, v]) => [String(k), v]),
              });
            }

            override update(changedProperties: Map<PropertyKey, unknown>) {
              if (!(changedProperties instanceof Map)) {
                invalidUpdateArgCount++;
                throw new Error('LitElement.update() called without Map changedProperties');
              }
              super.update(changedProperties);
            }

            override render() {
              if (!this._willUpdateRan) {
                prematureRenderCount++;
              }
              lifecycleLog.push({ phase: 'render' });
              return html\`
                <button ?disabled=\${this.disabled}>
                  <span class="label">\${this.label}</span>
                  <span class="count">\${this.count}</span>
                  <slot></slot>
                </button>
              \`;
            }

            override updated(changedProperties: Map<PropertyKey, unknown>) {
              lifecycleLog.push({
                phase: 'updated',
                changes: Array.from(changedProperties.entries()).map(([k, v]) => [String(k), v]),
              });
            }
          }

          const WrappedLitCard = HTMLPropsMixin(LitCard);
          WrappedLitCard.define('wrapped-lit-card');

          const el = new WrappedLitCard({
            label: 'Initial',
            disabled: true,
            count: 1,
            content: new Span({ className: 'slotted', textContent: 'Slot text' }),
          });
          document.body.appendChild(el);

          (window as any).el = el;
          (window as any).getMetrics = () => ({
            lifecycleLog: [...lifecycleLog],
            prematureRenderCount,
            invalidUpdateArgCount,
          });
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).el;
        await el.updateComplete;

        const initial = {
          labelText: el.shadowRoot?.querySelector('.label')?.textContent,
          countText: el.shadowRoot?.querySelector('.count')?.textContent,
          buttonDisabled: el.shadowRoot?.querySelector('button')?.disabled,
          reflectedDisabled: el.hasAttribute('disabled'),
          slottedText: el.querySelector('.slotted')?.textContent,
          assignedCount: (el.shadowRoot?.querySelector('slot') as HTMLSlotElement | null)?.assignedNodes().length,
          metrics: (window as any).getMetrics(),
        };

        // Trigger reactive property updates on wrapped LitElement
        el.label = 'Updated';
        el.disabled = false;
        el.count = 42;
        await el.updateComplete;

        const afterReactiveUpdate = {
          labelText: el.shadowRoot?.querySelector('.label')?.textContent,
          countText: el.shadowRoot?.querySelector('.count')?.textContent,
          buttonDisabled: el.shadowRoot?.querySelector('button')?.disabled,
          reflectedDisabled: el.hasAttribute('disabled'),
          metrics: (window as any).getMetrics(),
        };

        // Calling forceUpdate() on wrapped LitElement must not call Lit's update(undefined) or render()
        const renderCountBeforeForce = afterReactiveUpdate.metrics.lifecycleLog.filter(
          (entry: { phase: string }) => entry.phase === 'render',
        ).length;
        el.forceUpdate();
        await el.updateComplete;
        const afterForceMetrics = (window as any).getMetrics();
        const renderCountAfterForce = afterForceMetrics.lifecycleLog.filter(
          (entry: { phase: string }) => entry.phase === 'render',
        ).length;

        return {
          initial,
          afterReactiveUpdate,
          renderCountBeforeForce,
          renderCountAfterForce,
          finalPrematureRenderCount: afterForceMetrics.prematureRenderCount,
          finalInvalidUpdateArgCount: afterForceMetrics.invalidUpdateArgCount,
        };
      });

      assertEquals(result.initial.labelText, 'Initial');
      assertEquals(result.initial.countText, '1');
      assertEquals(result.initial.buttonDisabled, true);
      assertEquals(result.initial.reflectedDisabled, true);
      assertEquals(result.initial.slottedText, 'Slot text');
      assertEquals(result.initial.assignedCount, 1);
      assertEquals(result.initial.metrics.prematureRenderCount, 0);
      assertEquals(result.initial.metrics.invalidUpdateArgCount, 0);

      // Verify initial willUpdate and updated received exact changed property keys & initial old values (undefined before constructor defaults)
      const firstWillUpdate = result.initial.metrics.lifecycleLog.find(
        (e: { phase: string }) => e.phase === 'willUpdate',
      );
      const firstUpdated = result.initial.metrics.lifecycleLog.find(
        (e: { phase: string }) => e.phase === 'updated',
      );
      assertEquals(firstWillUpdate.changes, [
        ['label', undefined],
        ['disabled', undefined],
        ['count', undefined],
      ]);
      assertEquals(firstUpdated.changes, [
        ['label', undefined],
        ['disabled', undefined],
        ['count', undefined],
      ]);

      // Verify reactive update propagated changedProperties with exact old values
      assertEquals(result.afterReactiveUpdate.labelText, 'Updated');
      assertEquals(result.afterReactiveUpdate.countText, '42');
      assertEquals(result.afterReactiveUpdate.buttonDisabled, false);
      assertEquals(result.afterReactiveUpdate.reflectedDisabled, false);

      const willUpdates = result.afterReactiveUpdate.metrics.lifecycleLog.filter(
        (e: { phase: string }) => e.phase === 'willUpdate',
      );
      const updatedCalls = result.afterReactiveUpdate.metrics.lifecycleLog.filter(
        (e: { phase: string }) => e.phase === 'updated',
      );
      assertEquals(willUpdates.length, 2);
      assertEquals(willUpdates[1].changes, [
        ['label', 'Initial'],
        ['disabled', true],
        ['count', 1],
      ]);
      assertEquals(updatedCalls[1].changes, [
        ['label', 'Initial'],
        ['disabled', true],
        ['count', 1],
      ]);

      // Verify forceUpdate did not prematurely invoke Lit's render/update
      assertEquals(result.renderCountAfterForce, result.renderCountBeforeForce);
      assertEquals(result.finalPrematureRenderCount, 0);
      assertEquals(result.finalInvalidUpdateArgCount, 0);
    });

    await t.step(
      'reconciling wrapped LitElement inside html-props parent updates props and slots without clobbering Shadow DOM',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          import { LitElement, html } from 'lit';

          let litRenderCount = 0;

          class LitActionButton extends LitElement {
            static override properties = {
              label: { type: String },
              disabled: { type: Boolean },
            };

            declare label: string;
            declare disabled: boolean;

            constructor() {
              super();
              this.label = '';
              this.disabled = false;
            }

            override render() {
              litRenderCount++;
              return html\`
                <button class="lit-btn" ?disabled=\${this.disabled}>
                  <span class="lit-label">\${this.label}</span>
                  <slot></slot>
                </button>
              \`;
            }
          }

          const WrappedLitButton = HTMLPropsMixin(LitActionButton);
          WrappedLitButton.define('wrapped-lit-action-button');

          class HostParent extends HTMLPropsMixin(HTMLElement, {
            disabled: prop(false),
            label: prop('Save'),
            slotText: prop<string | null>('Click here'),
          }) {
            render() {
              const baseProps = {
                dataset: { key: 'action' },
                disabled: this.disabled,
                label: this.label,
              };
              return new WrappedLitButton(
                this.slotText === null ? baseProps : {
                  ...baseProps,
                  content: new Span({
                    dataset: { key: 'slot-span' },
                    textContent: this.slotText,
                  }),
                },
              );
            }
          }
          HostParent.define('lit-reconcile-host-parent');

          const parent = new HostParent();
          document.body.appendChild(parent);

          (window as any).parentEl = parent;
          (window as any).getLitRenderCount = () => litRenderCount;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const parent = (window as any).parentEl;
          const litChild = parent.querySelector("[data-key='action']");
          await litChild.updateComplete;

          const shadowRootBefore = litChild.shadowRoot;
          const shadowButtonBefore = litChild.shadowRoot?.querySelector('.lit-btn');
          const slotSpanBefore = litChild.querySelector("[data-key='slot-span']");

          const before = {
            label: litChild.shadowRoot?.querySelector('.lit-label')?.textContent,
            disabled: shadowButtonBefore?.disabled,
            slotText: slotSpanBefore?.textContent,
            litRenderCount: (window as any).getLitRenderCount(),
          };

          // Update parent props to trigger parent render + reconciliation of wrapped LitElement
          parent.disabled = true;
          parent.label = 'Saving...';
          parent.slotText = 'Please wait';
          await Promise.resolve();
          await litChild.updateComplete;

          const litChildAfter = parent.querySelector("[data-key='action']");
          const shadowButtonAfter = litChildAfter.shadowRoot?.querySelector('.lit-btn');
          const slotSpanAfter = litChildAfter.querySelector("[data-key='slot-span']");

          const after = {
            label: litChildAfter.shadowRoot?.querySelector('.lit-label')?.textContent,
            disabled: shadowButtonAfter?.disabled,
            slotText: slotSpanAfter?.textContent,
            litRenderCount: (window as any).getLitRenderCount(),
          };

          // Omitting content clears Light DOM slot children without clobbering Lit's Shadow DOM
          parent.slotText = null;
          await Promise.resolve();
          await litChild.updateComplete;

          return {
            before,
            sameHostInstance: litChildAfter === litChild,
            sameShadowRoot: litChildAfter.shadowRoot === shadowRootBefore,
            sameShadowButton: shadowButtonAfter === shadowButtonBefore,
            sameSlotSpan: slotSpanAfter === slotSpanBefore,
            after,
            afterClearContent: {
              lightChildCount: litChild.childNodes.length,
              shadowStillIntact: litChild.shadowRoot?.querySelector('.lit-btn') === shadowButtonBefore,
              shadowLabel: litChild.shadowRoot?.querySelector('.lit-label')?.textContent,
            },
          };
        });

        assertEquals(result.before, {
          label: 'Save',
          disabled: false,
          slotText: 'Click here',
          litRenderCount: 1,
        });
        assertEquals(result.sameHostInstance, true);
        assertEquals(result.sameShadowRoot, true);
        assertEquals(result.sameShadowButton, true);
        assertEquals(result.sameSlotSpan, true);
        assertEquals(result.after, {
          label: 'Saving...',
          disabled: true,
          slotText: 'Please wait',
          litRenderCount: 2,
        });
        assertEquals(result.afterClearContent, {
          lightChildCount: 0,
          shadowStillIntact: true,
          shadowLabel: 'Saving...',
        });
      },
    );

    await t.step(
      'wraps Light DOM LitElement without attaching unwanted ShadowRoot and preserves explicit template override fallback',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          import { LitElement, html } from 'lit';

          class LightDomLit extends LitElement {
            static override properties = {
              message: { type: String },
            };

            declare message: string;

            constructor() {
              super();
              this.message = 'Hello Light DOM';
            }

            override createRenderRoot() {
              return this;
            }

            override render() {
              return html\`<p class="light-msg">\${this.message}</p>\`;
            }
          }

          const WrappedLightLit = HTMLPropsMixin(LightDomLit);
          WrappedLightLit.define('wrapped-light-dom-lit');

          // Subclass explicitly overriding render() with a Lit template result tests isTemplateResult() fallback
          class ExtendedLit extends HTMLPropsMixin(LitElement) {
            static override properties = {
              heading: { type: String },
            };

            declare heading: string;

            constructor(...args: any[]) {
              super(...args);
              this.heading = 'Extended';
            }

            override render() {
              return html\`<h2>\${this.heading}</h2>\`;
            }
          }
          ExtendedLit.define('extended-lit-override');

          const lightEl = new WrappedLightLit({ message: 'From Props' });
          document.body.appendChild(lightEl);

          const extEl = new ExtendedLit({ heading: 'Subclassed Lit' });
          document.body.appendChild(extEl);

          (window as any).lightEl = lightEl;
          (window as any).extEl = extEl;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const lightEl = (window as any).lightEl;
          const extEl = (window as any).extEl;
          await lightEl.updateComplete;
          await extEl.updateComplete;

          lightEl.message = 'Updated Light DOM';
          await lightEl.updateComplete;

          return {
            lightHasShadowRoot: lightEl.shadowRoot !== null,
            lightText: lightEl.querySelector('.light-msg')?.textContent,
            extShadowHeading: extEl.shadowRoot?.querySelector('h2')?.textContent,
          };
        });

        assertEquals(result.lightHasShadowRoot, false);
        assertEquals(result.lightText, 'Updated Light DOM');
        assertEquals(result.extShadowHeading, 'Subclassed Lit');
      },
    );

    await t.step(
      'wraps generic third-party base with custom render(), update(arg), and requestUpdate(...args)',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          // Simulate a third-party framework base class (FAST / custom CE framework)
          class ThirdPartyFrameworkElement extends HTMLElement {
            private _title = 'init';
            private _initialized = false;
            renderCount = 0;
            prematureRenderCount = 0;
            updateCalls: Array<{ prop: string; prev: unknown; next: unknown }> = [];
            requestUpdateCalls: Array<unknown[]> = [];

            constructor() {
              super();
              this.attachShadow({ mode: 'open' });
            }

            get titleText() {
              return this._title;
            }

            set titleText(value: string) {
              const prev = this._title;
              this._title = value;
              this.requestUpdate('titleText', prev, value);
              if (this._initialized) {
                this.update({ prop: 'titleText', prev, next: value });
              }
            }

            connectedCallback() {
              this._initialized = true;
              this.render();
            }

            requestUpdate(...args: unknown[]) {
              this.requestUpdateCalls.push(args);
              return \`token:\${args.join(':')}\`;
            }

            update(change: { prop: string; prev: unknown; next: unknown }) {
              if (!change || typeof change !== 'object' || !('prop' in change)) {
                throw new Error('ThirdPartyFrameworkElement.update() requires a change descriptor');
              }
              this.updateCalls.push(change);
              this.render();
            }

            render() {
              if (!this._initialized) {
                this.prematureRenderCount++;
              }
              this.renderCount++;
              this.shadowRoot!.innerHTML = \`<div class="tp-title">\${this._title}</div><slot></slot>\`;
            }
          }

          // Double-wrap with HTMLPropsMixin + extra custom prop to ensure foreignBaseProto walks through mixins
          class WrappedLevel1 extends HTMLPropsMixin(ThirdPartyFrameworkElement, {
            badge: prop('v1'),
          }) {}
          class WrappedLevel2 extends HTMLPropsMixin(WrappedLevel1, {
            active: prop(false),
          }) {}
          WrappedLevel2.define('wrapped-third-party-el');

          const el = new WrappedLevel2({
            titleText: 'Hello FAST',
            badge: 'v2',
            content: new Span({ textContent: 'Projected' }),
          });
          document.body.appendChild(el);

          (window as any).el = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).el;

          const initialRenderCount = el.renderCount;
          const initialTitle = el.shadowRoot?.querySelector('.tp-title')?.textContent;
          const slottedText = el.textContent;

          // Forwarded requestUpdate(...args) must preserve all args and return base result
          const returnVal = el.requestUpdate('customKey', 'oldVal', { sync: true });

          // Updating html-props custom prop must NOT invoke third-party update(undefined) or render()
          el.badge = 'v3';
          el.active = true;
          await Promise.resolve();

          const renderCountAfterCustomProp = el.renderCount;

          // Updating third-party base prop goes through base lifecycle normally
          el.titleText = 'Updated FAST';

          return {
            initialRenderCount,
            initialTitle,
            slottedText,
            returnVal,
            renderCountAfterCustomProp,
            finalRenderCount: el.renderCount,
            finalTitle: el.shadowRoot?.querySelector('.tp-title')?.textContent,
            prematureRenderCount: el.prematureRenderCount,
            updateCalls: el.updateCalls,
            requestUpdateCallsCount: el.requestUpdateCalls.length,
            lastRequestUpdateCall: el.requestUpdateCalls[el.requestUpdateCalls.length - 1],
          };
        });

        assertEquals(result.initialRenderCount, 1);
        assertEquals(result.initialTitle, 'Hello FAST');
        assertEquals(result.slottedText, 'Projected');
        assertEquals(result.returnVal, 'token:customKey:oldVal:[object Object]');
        assertEquals(result.renderCountAfterCustomProp, 1);
        assertEquals(result.finalRenderCount, 2);
        assertEquals(result.finalTitle, 'Updated FAST');
        assertEquals(result.prematureRenderCount, 0);
        assertEquals(result.updateCalls, [
          { prop: 'titleText', prev: 'Hello FAST', next: 'Updated FAST' },
        ]);
        assertEquals(result.requestUpdateCallsCount, 3);
        assertEquals(result.lastRequestUpdateCall, ['titleText', 'Hello FAST', 'Updated FAST']);
      },
    );

    await t.step(
      'nested HTMLPropsMixin(HTMLPropsMixin(HTMLElement)) preserves inherited render(), update(), and requestUpdate()',
      async () => {
        await ctx.page.reload();
        await loadTestPage(ctx.page, {
          code: `
          class ParentPropsEl extends HTMLPropsMixin(HTMLElement, {
            count: prop(0),
          }) {
            renderCount = 0;
            updateCount = 0;

            update() {
              this.updateCount++;
              this.defaultUpdate();
            }

            render() {
              this.renderCount++;
              return new Div({ textContent: \`count=\${this.count},label=\${(this as any).label ?? ''}\` });
            }
          }

          class ChildPropsEl extends HTMLPropsMixin(ParentPropsEl, {
            label: prop('initial'),
          }) {}

          ParentPropsEl.define('nested-parent-props-el');
          ChildPropsEl.define('nested-child-props-el');

          const child = new ChildPropsEl({ count: 1, label: 'alpha' });
          document.body.appendChild(child);

          (window as any).child = child;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const child = (window as any).child;

          const initial = {
            text: child.textContent,
            renderCount: child.renderCount,
            updateCount: child.updateCount,
          };

          // Reactive prop update should call inherited update() -> defaultUpdate() -> inherited render() once
          child.count = 2;
          child.label = 'beta';
          await Promise.resolve();

          const afterPropUpdate = {
            text: child.textContent,
            renderCount: child.renderCount,
            updateCount: child.updateCount,
          };

          // Manual requestUpdate() should also forward through nested HTMLPropsMixin and trigger update()
          child.requestUpdate();
          await Promise.resolve();

          const afterRequestUpdate = {
            text: child.textContent,
            renderCount: child.renderCount,
            updateCount: child.updateCount,
          };

          return { initial, afterPropUpdate, afterRequestUpdate };
        });

        assertEquals(result.initial, {
          text: 'count=1,label=alpha',
          renderCount: 1,
          updateCount: 0,
        });
        assertEquals(result.afterPropUpdate, {
          text: 'count=2,label=beta',
          renderCount: 2,
          updateCount: 1,
        });
        assertEquals(result.afterRequestUpdate, {
          text: 'count=2,label=beta',
          renderCount: 3,
          updateCount: 2,
        });
      },
    );

    // Teardown
    await teardownBrowser(ctx);
  },
});
