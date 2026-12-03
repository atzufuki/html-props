/**
 * Reconciler Optimization & Correctness Tests (Playwright)
 *
 * Covers issue #59 (and complementary #54 static node optimization):
 * 1. Keyed insert, remove, and reorder with DOM identity preservation & minimal LIS moves
 * 2. Indexed O(N) Phase 1 keyed lookup (linear key-read complexity)
 * 3. Deterministic occurrence-order handling of duplicate keys (including mixed tags)
 * 4. Lazy descendant-ID scanning (querySelectorAll('[id]') skipped when Phase 1 matches)
 * 5. Descendant-ID fallback matching (Phase 2) for both plain DOM and built-in nodes
 * 6. Zero redundant DOM mutations on unchanged keyed subtrees and static <link>/<style> nodes
 *
 * @module
 */

import { assertEquals, assertLessOrEqual } from '@std/assert';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Reconciler Optimization & Correctness Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    ctx = await setupBrowser();

    // =========================================================================
    // 1. Keyed insert, remove, and reorder
    // =========================================================================

    await t.step('keyed insert, remove, and reorder preserve DOM node identity and exact order', async () => {
      await loadTestPage(ctx.page, {
        code: `
          interface Item {
            id: string;
            label: string;
          }

          class KeyedList extends HTMLPropsMixin(HTMLElement, {
            items: prop<Item[]>([]),
          }) {
            render() {
              return new Ul({
                dataset: { key: 'list' },
                content: this.items.map((item) =>
                  new Li({
                    dataset: { key: item.id },
                    textContent: item.label,
                  })
                ),
              });
            }
          }
          KeyedList.define('keyed-list-ops');

          const el = new KeyedList({
            items: [
              { id: 'a', label: 'A' },
              { id: 'b', label: 'B' },
              { id: 'c', label: 'C' },
              { id: 'd', label: 'D' },
            ],
          });
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const ul = el.querySelector('ul') as HTMLUListElement;

        const snapshot = () =>
          Array.from(ul.children).map((li) => ({
            key: (li as HTMLElement).dataset.key,
            text: li.textContent,
          }));

        const initialRefs: Record<string, Element> = {};
        for (const li of Array.from(ul.children)) {
          initialRefs[(li as HTMLElement).dataset.key!] = li;
        }

        // Insert at front, middle, end
        el.items = [
          { id: 'start', label: 'Start' },
          { id: 'a', label: 'A1' },
          { id: 'mid', label: 'Mid' },
          { id: 'b', label: 'B' },
          { id: 'c', label: 'C' },
          { id: 'd', label: 'D' },
          { id: 'end', label: 'End' },
        ];
        await Promise.resolve();
        const afterInsert = snapshot();
        const insertIdentityPreserved = ['a', 'b', 'c', 'd'].every(
          (k) => ul.querySelector(`[data-key='${k}']`) === initialRefs[k],
        );

        // Save newly inserted refs too
        for (const k of ['start', 'mid', 'end']) {
          initialRefs[k] = ul.querySelector(`[data-key='${k}']`)!;
        }

        // Remove from front, middle, end
        el.items = [
          { id: 'a', label: 'A1' },
          { id: 'b', label: 'B' },
          { id: 'd', label: 'D' },
        ];
        await Promise.resolve();
        const afterRemove = snapshot();
        const removeIdentityPreserved = ['a', 'b', 'd'].every(
          (k) => ul.querySelector(`[data-key='${k}']`) === initialRefs[k],
        );
        const removedDetached = ['start', 'mid', 'c', 'end'].every((k) => !initialRefs[k].isConnected);

        // Reorder: reverse + rotate + insert back
        el.items = [
          { id: 'd', label: 'D2' },
          { id: 'x', label: 'X' },
          { id: 'b', label: 'B2' },
          { id: 'a', label: 'A2' },
        ];
        await Promise.resolve();
        const afterReorder = snapshot();
        const reorderIdentityPreserved = ['a', 'b', 'd'].every(
          (k) => ul.querySelector(`[data-key='${k}']`) === initialRefs[k],
        );

        // Count insertBefore calls for single-element rotation [d, x, b, a] -> [x, b, a, d]
        // LIS is [x, b, a], so only 'd' should be moved (1 insertBefore call)
        let moveCalls = 0;
        const origInsertBefore = ul.insertBefore.bind(ul);
        ul.insertBefore = ((node: Node, refNode: Node | null) => {
          moveCalls++;
          return origInsertBefore(node, refNode);
        }) as typeof ul.insertBefore;

        el.items = [
          { id: 'x', label: 'X' },
          { id: 'b', label: 'B2' },
          { id: 'a', label: 'A2' },
          { id: 'd', label: 'D2' },
        ];
        await Promise.resolve();
        const afterRotate = snapshot();

        return {
          afterInsert,
          insertIdentityPreserved,
          afterRemove,
          removeIdentityPreserved,
          removedDetached,
          afterReorder,
          reorderIdentityPreserved,
          afterRotate,
          moveCalls,
        };
      });

      assertEquals(result.afterInsert, [
        { key: 'start', text: 'Start' },
        { key: 'a', text: 'A1' },
        { key: 'mid', text: 'Mid' },
        { key: 'b', text: 'B' },
        { key: 'c', text: 'C' },
        { key: 'd', text: 'D' },
        { key: 'end', text: 'End' },
      ]);
      assertEquals(result.insertIdentityPreserved, true);

      assertEquals(result.afterRemove, [
        { key: 'a', text: 'A1' },
        { key: 'b', text: 'B' },
        { key: 'd', text: 'D' },
      ]);
      assertEquals(result.removeIdentityPreserved, true);
      assertEquals(result.removedDetached, true);

      assertEquals(result.afterReorder, [
        { key: 'd', text: 'D2' },
        { key: 'x', text: 'X' },
        { key: 'b', text: 'B2' },
        { key: 'a', text: 'A2' },
      ]);
      assertEquals(result.reorderIdentityPreserved, true);

      assertEquals(result.afterRotate, [
        { key: 'x', text: 'X' },
        { key: 'b', text: 'B2' },
        { key: 'a', text: 'A2' },
        { key: 'd', text: 'D2' },
      ]);
      assertEquals(result.moveCalls, 1, 'LIS should move only the single rotated element');
    });

    // =========================================================================
    // 2. O(N) Phase 1 keyed lookup complexity
    // =========================================================================

    await t.step('Phase 1 keyed reconciliation performs O(N) lookups on large reversed lists', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const N = 400;
          let idReads = 0;
          let trackReads = false;

          function makeKeyedNode(id: string, label: string, shouldTrack: boolean): HTMLLIElement {
            const li = document.createElement('li');
            li.setAttribute('id', id);
            li.textContent = label;
            if (shouldTrack) {
              Object.defineProperty(li, 'id', {
                configurable: true,
                get() {
                  idReads++;
                  return id;
                },
              });
            }
            return li;
          }

          class LargeKeyedList extends HTMLPropsMixin(HTMLElement, {
            reversed: prop(false),
          }) {
            render() {
              const items: HTMLLIElement[] = [];
              for (let i = 0; i < N; i++) {
                const idx = this.reversed ? N - 1 - i : i;
                items.push(makeKeyedNode(\`item-\${idx}\`, \`Row \${idx}\`, trackReads));
              }
              return items;
            }
          }
          LargeKeyedList.define('large-keyed-list');

          const el = new LargeKeyedList();
          document.body.appendChild(el);

          const initialNodes = Array.from(el.children) as HTMLLIElement[];
          // Instrument existing DOM nodes' id getter before reverse reconciliation
          for (let i = 0; i < initialNodes.length; i++) {
            const node = initialNodes[i];
            const id = node.getAttribute('id')!;
            Object.defineProperty(node, 'id', {
              configurable: true,
              get() {
                idReads++;
                return id;
              },
            });
          }

          idReads = 0;
          trackReads = true;
          el.reversed = true;

          (window as any).testData = {
            n: N,
            el,
            initialNodes,
            getIdReads: () => idReads,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => {
        const { n, el, initialNodes, getIdReads } = (window as any).testData;
        const afterNodes = Array.from(el.children) as HTMLLIElement[];
        const allIdentityPreserved = afterNodes.every((node, i) => node === initialNodes[n - 1 - i]);
        return {
          n,
          count: afterNodes.length,
          allIdentityPreserved,
          firstText: afterNodes[0]?.textContent,
          lastText: afterNodes[n - 1]?.textContent,
          idReads: getIdReads(),
        };
      });
      assertEquals(result.count, 400);
      assertEquals(result.allIdentityPreserved, true);
      assertEquals(result.firstText, 'Row 399');
      assertEquals(result.lastText, 'Row 0');
      // With O(N^2) scanning, reversing 400 items would read `.id` > 80,000 times.
      // With O(N) indexed lookup and cached keys, each from+to node is read once (2 * N = 800).
      assertLessOrEqual(
        result.idReads,
        result.n * 2,
        `Expected O(N) key reads (<= ${result.n * 2}), got ${result.idReads}`,
      );
    });

    // =========================================================================
    // 3. Duplicate keys — deterministic occurrence-order matching
    // =========================================================================

    await t.step(
      'duplicate keys match deterministically in occurrence order across updates, inserts, and removals',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          interface Entry {
            key: string;
            text: string;
          }

          class DupKeyList extends HTMLPropsMixin(HTMLElement, {
            entries: prop<Entry[]>([]),
          }) {
            render() {
              return this.entries.map((entry) =>
                new Div({
                  dataset: { key: entry.key },
                  textContent: entry.text,
                })
              );
            }
          }
          DupKeyList.define('dup-key-list');

          const el = new DupKeyList({
            entries: [
              { key: 'dup', text: 'first' },
              { key: 'uniq', text: 'unique' },
              { key: 'dup', text: 'second' },
              { key: 'dup', text: 'third' },
            ],
          });
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const [d0, u0, d1, d2] = Array.from(el.children) as HTMLElement[];

          // Reorder unique item while keeping 3 duplicate keys -> occurrence order must map d0, d1, d2 in order
          el.entries = [
            { key: 'dup', text: 'first-v2' },
            { key: 'dup', text: 'second-v2' },
            { key: 'uniq', text: 'unique-v2' },
            { key: 'dup', text: 'third-v2' },
          ];
          await Promise.resolve();
          const afterReorder = Array.from(el.children) as HTMLElement[];
          const reorderMatch = {
            same0: afterReorder[0] === d0,
            same1: afterReorder[1] === d1,
            sameUniq: afterReorder[2] === u0,
            same2: afterReorder[3] === d2,
            texts: afterReorder.map((n) => n.textContent),
          };

          // Add a 4th duplicate key -> first 3 retain d0, d1, d2, 4th is newly inserted
          el.entries = [
            { key: 'dup', text: 'first-v3' },
            { key: 'dup', text: 'second-v3' },
            { key: 'dup', text: 'third-v3' },
            { key: 'dup', text: 'fourth-new' },
          ];
          await Promise.resolve();
          const afterAdd = Array.from(el.children) as HTMLElement[];
          const addMatch = {
            len: afterAdd.length,
            same0: afterAdd[0] === d0,
            same1: afterAdd[1] === d1,
            same2: afterAdd[2] === d2,
            fourthIsNew: afterAdd[3] !== d0 && afterAdd[3] !== d1 && afterAdd[3] !== d2 && afterAdd[3] !== u0,
            uniqRemoved: !u0.isConnected,
            texts: afterAdd.map((n) => n.textContent),
          };

          // Shrink back to 1 duplicate key -> retains d0, removes trailing duplicates
          const d3 = afterAdd[3];
          el.entries = [{ key: 'dup', text: 'only-first' }];
          await Promise.resolve();
          const afterShrink = Array.from(el.children) as HTMLElement[];
          const shrinkMatch = {
            len: afterShrink.length,
            same0: afterShrink[0] === d0,
            removedOthers: !d1.isConnected && !d2.isConnected && !d3.isConnected,
            text: afterShrink[0]?.textContent,
          };

          return { reorderMatch, addMatch, shrinkMatch };
        });

        assertEquals(result.reorderMatch, {
          same0: true,
          same1: true,
          sameUniq: true,
          same2: true,
          texts: ['first-v2', 'second-v2', 'unique-v2', 'third-v2'],
        });
        assertEquals(result.addMatch, {
          len: 4,
          same0: true,
          same1: true,
          same2: true,
          fourthIsNew: true,
          uniqRemoved: true,
          texts: ['first-v3', 'second-v3', 'third-v3', 'fourth-new'],
        });
        assertEquals(result.shrinkMatch, {
          len: 1,
          same0: true,
          removedOthers: true,
          text: 'only-first',
        });
      },
    );

    await t.step(
      'duplicate keys with mixed tag names match compatible tags without dropping earlier candidates',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class MixedTagDupHost extends HTMLPropsMixin(HTMLElement, {
            swapped: prop(false),
          }) {
            render() {
              const div = new Div({ dataset: { key: 'shared' }, textContent: this.swapped ? 'Div2' : 'Div1' });
              const span = new Span({ dataset: { key: 'shared' }, textContent: this.swapped ? 'Span2' : 'Span1' });
              return this.swapped ? [span, div] : [div, span];
            }
          }
          MixedTagDupHost.define('mixed-tag-dup-host');

          const el = new MixedTagDupHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const origDiv = el.children[0];
          const origSpan = el.children[1];

          el.swapped = true;
          await Promise.resolve();

          return {
            firstIsOrigSpan: el.children[0] === origSpan,
            secondIsOrigDiv: el.children[1] === origDiv,
            texts: [el.children[0]?.textContent, el.children[1]?.textContent],
          };
        });

        assertEquals(result, {
          firstIsOrigSpan: true,
          secondIsOrigDiv: true,
          texts: ['Span2', 'Div2'],
        });
      },
    );

    // =========================================================================
    // 4. Lazy descendant ID scanning — querySelectorAll('[id]') skipped
    // =========================================================================

    await t.step("querySelectorAll('[id]') is NOT called when all nodes are matched in Phase 1", async () => {
      await loadTestPage(ctx.page, {
        code: `
          interface RowItem {
            key: string;
            label: string;
          }

          class KeyedWithNestedIds extends HTMLPropsMixin(HTMLElement, {
            items: prop<RowItem[]>([]),
          }) {
            render() {
              return this.items.map((item) =>
                new Div({
                  dataset: { key: item.key },
                  content: [
                    new Span({
                      dataset: { key: \`span-\${item.key}\` },
                      id: \`nested-\${item.key}\`,
                      textContent: item.label,
                    }),
                  ],
                })
              );
            }
          }
          KeyedWithNestedIds.define('keyed-nested-ids');

          const el = new KeyedWithNestedIds({
            items: [
              { key: 'k1', label: 'One' },
              { key: 'k2', label: 'Two' },
              { key: 'k3', label: 'Three' },
            ],
          });
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        let qsaIdCalls = 0;
        const origQSA = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (selector: string) {
          if (selector === '[id]') {
            qsaIdCalls++;
          }
          return origQSA.call(this, selector);
        };

        try {
          // Reorder all keyed items
          el.items = [
            { key: 'k3', label: 'Three' },
            { key: 'k1', label: 'One-updated' },
            { key: 'k2', label: 'Two' },
          ];
          await Promise.resolve();
          const afterReorder = qsaIdCalls;

          // Pure keyed insert
          el.items = [
            { key: 'k3', label: 'Three' },
            { key: 'k1', label: 'One-updated' },
            { key: 'k2', label: 'Two' },
            { key: 'k4', label: 'Four' },
          ];
          await Promise.resolve();
          const afterInsert = qsaIdCalls;

          // Pure keyed remove
          el.items = [
            { key: 'k3', label: 'Three' },
            { key: 'k2', label: 'Two' },
          ];
          await Promise.resolve();
          const afterRemove = qsaIdCalls;

          // Simultaneous keyed remove (k3) + keyed insert (k5)
          el.items = [
            { key: 'k2', label: 'Two' },
            { key: 'k5', label: 'Five' },
          ];
          await Promise.resolve();
          const afterReplaceKeyed = qsaIdCalls;

          return {
            afterReorder,
            afterInsert,
            afterRemove,
            afterReplaceKeyed,
            finalKeys: Array.from(el.children).map((c) => (c as HTMLElement).dataset.key),
            finalTexts: Array.from(el.children).map((c) => (c as HTMLElement).textContent),
          };
        } finally {
          Element.prototype.querySelectorAll = origQSA;
        }
      });

      assertEquals(result.afterReorder, 0, "querySelectorAll('[id]') must not be called on keyed reorder");
      assertEquals(result.afterInsert, 0, "querySelectorAll('[id]') must not be called on keyed insert");
      assertEquals(result.afterRemove, 0, "querySelectorAll('[id]') must not be called on keyed remove");
      assertEquals(result.afterReplaceKeyed, 0, "querySelectorAll('[id]') must not be called on keyed replace");
      assertEquals(result.finalKeys, ['k2', 'k5']);
      assertEquals(result.finalTexts, ['Two', 'Five']);
    });

    await t.step(
      "querySelectorAll('[id]') only scans remaining unmatched elements in mixed keyed/unkeyed lists",
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class MixedListHost extends HTMLPropsMixin(HTMLElement, {
            flipped: prop(false),
          }) {
            render() {
              const keyed1 = document.createElement('div');
              keyed1.dataset.key = 'fixed-1';
              keyed1.innerHTML = '<span id="k1-inner">Keyed 1</span>';

              const keyed2 = document.createElement('div');
              keyed2.dataset.key = 'fixed-2';
              keyed2.innerHTML = '<span id="k2-inner">Keyed 2</span>';

              const unkeyedA = document.createElement('section');
              unkeyedA.innerHTML = '<span id="sec-a">Section A</span>';

              const unkeyedB = document.createElement('section');
              unkeyedB.innerHTML = '<span id="sec-b">Section B</span>';

              return this.flipped
                ? [keyed1, unkeyedB, keyed2, unkeyedA]
                : [keyed1, unkeyedA, keyed2, unkeyedB];
            }
          }
          MixedListHost.define('mixed-qsa-host');

          const el = new MixedListHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const [origK1, origSecA, origK2, origSecB] = Array.from(el.children) as HTMLElement[];

          const scannedElements: Element[] = [];
          const origQSA = Element.prototype.querySelectorAll;
          Element.prototype.querySelectorAll = function (selector: string) {
            if (selector === '[id]') {
              scannedElements.push(this);
            }
            return origQSA.call(this, selector);
          };

          try {
            el.flipped = true;
            await Promise.resolve();
            const after = Array.from(el.children);
            return {
              keyedScanned: scannedElements.includes(origK1) || scannedElements.includes(origK2),
              unkeyedScanned: scannedElements.includes(origSecA) && scannedElements.includes(origSecB),
              preservedOrderAndIdentity: after[0] === origK1 &&
                after[1] === origSecB &&
                after[2] === origK2 &&
                after[3] === origSecA,
            };
          } finally {
            Element.prototype.querySelectorAll = origQSA;
          }
        });

        assertEquals(result.keyedScanned, false, 'Already-matched Phase 1 keyed nodes must not be scanned');
        assertEquals(result.unkeyedScanned, true, 'Unmatched unkeyed elements should be scanned lazily in Phase 2');
        assertEquals(result.preservedOrderAndIdentity, true);
      },
    );

    // =========================================================================
    // 5. Descendant-ID fallback matching (Phase 2)
    // =========================================================================

    await t.step('descendant-ID fallback matches unkeyed built-in and plain DOM wrappers across reorders', async () => {
      await loadTestPage(ctx.page, {
        code: `
          class DescendantIdForm extends HTMLPropsMixin(HTMLElement, {
            order: prop<string[]>(['a', 'b', 'c']),
          }) {
            render() {
              return this.order.map((name) =>
                new Div({
                  className: 'field-group',
                  content: [
                    new Input({ id: \`field-\${name}\`, placeholder: name }),
                  ],
                })
              );
            }
          }
          DescendantIdForm.define('descendant-id-form');

          const el = new DescendantIdForm();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const [wrapA, wrapB, wrapC] = Array.from(el.children) as HTMLElement[];
        const inputA = wrapA.querySelector('#field-a') as HTMLInputElement;
        const inputB = wrapB.querySelector('#field-b') as HTMLInputElement;
        const inputC = wrapC.querySelector('#field-c') as HTMLInputElement;

        // Mutate live input values and focus inputB (which stays in LIS when moving wrapC to front)
        inputA.value = 'typed-a';
        inputB.value = 'typed-b';
        inputC.value = 'typed-c';
        inputB.focus();

        // Reorder: [a, b, c] -> [c, a, b]
        el.order = ['c', 'a', 'b'];
        await Promise.resolve();

        const afterWrappers = Array.from(el.children) as HTMLElement[];
        return {
          wrapperIdentity: afterWrappers[0] === wrapC &&
            afterWrappers[1] === wrapA &&
            afterWrappers[2] === wrapB,
          inputIdentity: afterWrappers[0].querySelector('#field-c') === inputC &&
            afterWrappers[1].querySelector('#field-a') === inputA &&
            afterWrappers[2].querySelector('#field-b') === inputB,
          valuesPreserved: [inputC.value, inputA.value, inputB.value],
          focusPreserved: document.activeElement === inputB,
        };
      });

      assertEquals(result.wrapperIdentity, true, 'Unkeyed wrapper divs should match by descendant input IDs');
      assertEquals(result.inputIdentity, true, 'Descendant input nodes should preserve DOM identity');
      assertEquals(result.valuesPreserved, ['typed-c', 'typed-a', 'typed-b']);
      assertEquals(result.focusPreserved, true, 'Focus on non-moved input should be preserved across reorder');
    });

    // =========================================================================
    // 6. Unchanged keyed subtrees & static <link>/<style> nodes (#54 + #59)
    // =========================================================================

    await t.step('unchanged keyed subtrees produce zero DOM mutations during parent re-renders', async () => {
      await loadTestPage(ctx.page, {
        code: `
          interface Card {
            id: string;
            title: string;
            color: string;
          }

          class CardList extends HTMLPropsMixin(HTMLElement, {
            headerTick: prop(0),
            cards: prop<Card[]>([]),
          }) {
            render() {
              return [
                new Div({ dataset: { key: 'header' }, textContent: \`Tick \${this.headerTick}\` }),
                new Ul({
                  dataset: { key: 'cards' },
                  content: this.cards.map((card) =>
                    new Li({
                      dataset: { key: card.id },
                      className: 'card-item',
                      style: { color: card.color },
                      textContent: card.title,
                    })
                  ),
                }),
              ];
            }
          }
          CardList.define('unchanged-keyed-cards');

          const el = new CardList({
            cards: [
              { id: 'c1', title: 'Alpha', color: 'red' },
              { id: 'c2', title: 'Beta', color: 'green' },
              { id: 'c3', title: 'Gamma', color: 'blue' },
            ],
          });
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
      });

      const result = await ctx.page.evaluate(async () => {
        const el = (window as any).testElement;
        const ul = el.querySelector('ul') as HTMLUListElement;
        const c1 = ul.querySelector("[data-key='c1']") as HTMLLIElement;
        const c2 = ul.querySelector("[data-key='c2']") as HTMLLIElement;
        const c3 = ul.querySelector("[data-key='c3']") as HTMLLIElement;

        const mutationsOnUl: string[] = [];
        const observer = new MutationObserver((records) => {
          for (const r of records) {
            mutationsOnUl.push(`${r.type}:${(r.target as HTMLElement).dataset?.key ?? r.target.nodeName}`);
          }
        });
        observer.observe(ul, {
          childList: true,
          attributes: true,
          characterData: true,
          subtree: true,
        });

        // Update unrelated header state -> zero mutations anywhere in <ul>
        el.headerTick = 1;
        await Promise.resolve();
        el.headerTick = 2;
        await Promise.resolve();
        const recordsAfterUnrelated = observer.takeRecords();

        // Update ONLY c2 -> c1 and c3 must have zero mutations, c2 updates cleanly
        el.cards = [
          { id: 'c1', title: 'Alpha', color: 'red' },
          { id: 'c2', title: 'Beta Updated', color: 'purple' },
          { id: 'c3', title: 'Gamma', color: 'blue' },
        ];
        await Promise.resolve();
        const recordsAfterSingleCard = observer.takeRecords();
        observer.disconnect();

        const touchedTargets = recordsAfterSingleCard.map((r) => (r.target as HTMLElement).dataset?.key);

        return {
          unrelatedMutationCount: recordsAfterUnrelated.length + mutationsOnUl.length,
          c1Unchanged: !touchedTargets.includes('c1'),
          c3Unchanged: !touchedTargets.includes('c3'),
          sameNodes: ul.querySelector("[data-key='c1']") === c1 &&
            ul.querySelector("[data-key='c2']") === c2 &&
            ul.querySelector("[data-key='c3']") === c3,
          c2Text: c2.textContent,
          c2Color: c2.style.color,
        };
      });

      assertEquals(result.unrelatedMutationCount, 0, 'Unchanged keyed subtree must produce zero DOM mutations');
      assertEquals(result.c1Unchanged, true, 'Unchanged sibling c1 must not be mutated');
      assertEquals(result.c3Unchanged, true, 'Unchanged sibling c3 must not be mutated');
      assertEquals(result.sameNodes, true);
      assertEquals(result.c2Text, 'Beta Updated');
      assertEquals(result.c2Color, 'purple');
    });

    await t.step(
      'static <link> and <style> elements skip mutations when unchanged and update when properties change',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          import { Link, Style } from './src/built-ins/mod.ts';

          class StyledDropdown extends HTMLPropsMixin(HTMLElement, {
            open: prop(false),
            stylesheetHref: prop('/static-theme.css'),
            cssText: prop('.menu { display: none; }'),
          }) {
            static shadowRootOptions: ShadowRootInit = { mode: 'open' };
            render() {
              return new Div({
                className: \`dropdown \${this.open ? 'open' : ''}\`,
                content: [
                  new Link({
                    rel: 'stylesheet',
                    href: this.stylesheetHref,
                  }),
                  new Style({
                    textContent: this.cssText,
                  }),
                  new Span({
                    textContent: this.open ? 'Open' : 'Closed',
                  }),
                ],
              });
            }
          }
          StyledDropdown.define('styled-dropdown-static');

          const el = new StyledDropdown();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const root = el.shadowRoot as ShadowRoot;
          const link = root.querySelector('link') as HTMLLinkElement;
          const style = root.querySelector('style') as HTMLStyleElement;
          const span = root.querySelector('span') as HTMLSpanElement;

          const linkObs = new MutationObserver(() => {});
          const styleObs = new MutationObserver(() => {});
          linkObs.observe(link, { attributes: true, childList: true, characterData: true, subtree: true });
          styleObs.observe(style, { attributes: true, childList: true, characterData: true, subtree: true });

          // Toggle unrelated dropdown open state multiple times
          el.open = true;
          await Promise.resolve();
          el.open = false;
          await Promise.resolve();
          el.open = true;
          await Promise.resolve();

          const linkMutationsWhileUnchanged = linkObs.takeRecords().length;
          const styleMutationsWhileUnchanged = styleObs.takeRecords().length;
          const sameStaticNodes = root.querySelector('link') === link && root.querySelector('style') === style;
          const spanText = span.textContent;

          // Now change <link> href and <style> textContent -> both MUST update in place
          el.stylesheetHref = '/dark-theme.css';
          el.cssText = '.menu { display: block; }';
          await Promise.resolve();

          const linkMutationsAfterChange = linkObs.takeRecords().length;
          const styleMutationsAfterChange = styleObs.takeRecords().length;

          linkObs.disconnect();
          styleObs.disconnect();

          return {
            linkMutationsWhileUnchanged,
            styleMutationsWhileUnchanged,
            sameStaticNodes,
            spanText,
            sameAfterChange: root.querySelector('link') === link && root.querySelector('style') === style,
            linkHrefAfterChange: link.getAttribute('href'),
            styleTextAfterChange: style.textContent,
            linkMutationsAfterChange,
            styleMutationsAfterChange,
          };
        });

        assertEquals(result.linkMutationsWhileUnchanged, 0, 'Unchanged <link> must produce zero DOM mutations');
        assertEquals(result.styleMutationsWhileUnchanged, 0, 'Unchanged <style> must produce zero DOM mutations');
        assertEquals(result.sameStaticNodes, true);
        assertEquals(result.spanText, 'Open');
        assertEquals(result.sameAfterChange, true);
        assertEquals(result.linkHrefAfterChange, '/dark-theme.css');
        assertEquals(result.styleTextAfterChange, '.menu { display: block; }');
        assertEquals(result.linkMutationsAfterChange > 0, true, 'Changed <link> href must update DOM');
        assertEquals(result.styleMutationsAfterChange > 0, true, 'Changed <style> textContent must update DOM');
      },
    );

    await t.step(
      'removing one of two unkeyed <link> elements preserves the remaining unchanged <link> without reload',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          import { Link } from './src/built-ins/mod.ts';

          class MultiLinkHost extends HTMLPropsMixin(HTMLElement, {
            includeFirst: prop(true),
          }) {
            render() {
              const links = [
                new Link({ rel: 'stylesheet', href: '/second.css' }),
              ];
              if (this.includeFirst) {
                links.unshift(new Link({ rel: 'stylesheet', href: '/first.css' }));
              }
              return links;
            }
          }
          MultiLinkHost.define('multi-link-host');

          const el = new MultiLinkHost();
          document.body.appendChild(el);
          (window as any).testElement = el;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const el = (window as any).testElement;
          const [firstLink, secondLink] = Array.from(el.querySelectorAll('link')) as HTMLLinkElement[];

          const obs = new MutationObserver(() => {});
          obs.observe(secondLink, { attributes: true });

          el.includeFirst = false;
          await Promise.resolve();

          const secondMutations = obs.takeRecords().length;
          obs.disconnect();

          const remaining = Array.from(el.querySelectorAll('link')) as HTMLLinkElement[];
          return {
            remainingCount: remaining.length,
            preservedSecond: remaining[0] === secondLink,
            firstRemoved: !firstLink.isConnected,
            secondHref: secondLink.getAttribute('href'),
            secondMutations,
          };
        });

        assertEquals(result, {
          remainingCount: 1,
          preservedSecond: true,
          firstRemoved: true,
          secondHref: '/second.css',
          secondMutations: 0,
        });
      },
    );

    // =========================================================================
    // 7. Cross-class & namespace constructor compatibility (issue #73)
    // =========================================================================

    await t.step(
      'reconciler never cross-morphs plain <div> with new Div() or distinct { extends: "div" } classes',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class DivA extends HTMLPropsMixin(HTMLDivElement, {
            roleTag: prop('a'),
          }) {}
          DivA.define('reconcile-div-a', { extends: 'div' });

          class DivB extends HTMLPropsMixin(HTMLDivElement, {
            roleTag: prop('b'),
          }) {}
          DivB.define('reconcile-div-b', { extends: 'div' });

          class CrossClassHost extends HTMLPropsMixin(HTMLElement, {
            stage: prop<'plain' | 'builtin' | 'divA' | 'divB' | 'plainAgain'>('plain'),
          }) {
            render() {
              if (this.stage === 'plain') {
                const el = document.createElement('div');
                el.dataset.key = 'shared';
                el.className = 'plain-cls';
                el.textContent = 'Plain';
                const unkeyed = document.createElement('div');
                unkeyed.className = 'unkeyed-plain';
                unkeyed.textContent = 'Unkeyed Plain';
                return [el, unkeyed];
              }
              if (this.stage === 'builtin') {
                return [
                  new Div({ dataset: { key: 'shared' }, className: 'builtin-cls', textContent: 'BuiltIn' }),
                  new Div({ className: 'unkeyed-builtin', textContent: 'Unkeyed BuiltIn' }),
                ];
              }
              if (this.stage === 'divA') {
                return [
                  new DivA({ dataset: { key: 'shared' }, className: 'a-cls', textContent: 'DivA' }),
                  new DivA({ className: 'unkeyed-a', textContent: 'Unkeyed A' }),
                ];
              }
              if (this.stage === 'divB') {
                return [
                  new DivB({ dataset: { key: 'shared' }, className: 'b-cls', textContent: 'DivB' }),
                  new DivB({ className: 'unkeyed-b', textContent: 'Unkeyed B' }),
                ];
              }
              const el = document.createElement('div');
              el.dataset.key = 'shared';
              el.className = 'plain-again';
              el.textContent = 'Plain Again';
              return [el];
            }
          }
          CrossClassHost.define('cross-class-host');

          const host = new CrossClassHost();
          document.body.appendChild(host);
          (window as any).testHost = host;
          (window as any).classes = { Div, DivA, DivB };
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const host = (window as any).testHost;
          const { Div, DivA, DivB } = (window as any).classes;

          const snap = () => ({
            keyedClass: host.children[0]?.className,
            keyedText: host.children[0]?.textContent,
            keyedIsDiv: host.children[0] instanceof Div,
            keyedIsDivA: host.children[0] instanceof DivA,
            keyedIsDivB: host.children[0] instanceof DivB,
            keyedIsPlain: host.children[0]?.constructor === HTMLDivElement,
            unkeyedClass: host.children[1]?.className ?? null,
            unkeyedText: host.children[1]?.textContent ?? null,
            unkeyedIsDiv: host.children[1] instanceof Div,
            unkeyedIsDivA: host.children[1] instanceof DivA,
            unkeyedIsDivB: host.children[1] instanceof DivB,
          });

          const plain0 = host.children[0];
          const plain1 = host.children[1];

          host.stage = 'builtin';
          await Promise.resolve();
          const builtinSnap = {
            ...snap(),
            replacedKeyed: host.children[0] !== plain0 && !plain0.isConnected,
            replacedUnkeyed: host.children[1] !== plain1 && !plain1.isConnected,
          };
          const builtin0 = host.children[0];
          const builtin1 = host.children[1];

          host.stage = 'divA';
          await Promise.resolve();
          const divASnap = {
            ...snap(),
            replacedKeyed: host.children[0] !== builtin0 && !builtin0.isConnected,
            replacedUnkeyed: host.children[1] !== builtin1 && !builtin1.isConnected,
          };
          const divA0 = host.children[0];
          const divA1 = host.children[1];

          host.stage = 'divB';
          await Promise.resolve();
          const divBSnap = {
            ...snap(),
            replacedKeyed: host.children[0] !== divA0 && !divA0.isConnected,
            replacedUnkeyed: host.children[1] !== divA1 && !divA1.isConnected,
          };
          const divB0 = host.children[0];

          host.stage = 'plainAgain';
          await Promise.resolve();
          const plainAgainSnap = {
            ...snap(),
            replacedKeyed: host.children[0] !== divB0 && !divB0.isConnected,
          };

          return { builtinSnap, divASnap, divBSnap, plainAgainSnap };
        });

        assertEquals(result.builtinSnap, {
          keyedClass: 'builtin-cls',
          keyedText: 'BuiltIn',
          keyedIsDiv: true,
          keyedIsDivA: false,
          keyedIsDivB: false,
          keyedIsPlain: false,
          unkeyedClass: 'unkeyed-builtin',
          unkeyedText: 'Unkeyed BuiltIn',
          unkeyedIsDiv: true,
          unkeyedIsDivA: false,
          unkeyedIsDivB: false,
          replacedKeyed: true,
          replacedUnkeyed: true,
        });

        assertEquals(result.divASnap, {
          keyedClass: 'a-cls',
          keyedText: 'DivA',
          keyedIsDiv: false,
          keyedIsDivA: true,
          keyedIsDivB: false,
          keyedIsPlain: false,
          unkeyedClass: 'unkeyed-a',
          unkeyedText: 'Unkeyed A',
          unkeyedIsDiv: false,
          unkeyedIsDivA: true,
          unkeyedIsDivB: false,
          replacedKeyed: true,
          replacedUnkeyed: true,
        });

        assertEquals(result.divBSnap, {
          keyedClass: 'b-cls',
          keyedText: 'DivB',
          keyedIsDiv: false,
          keyedIsDivA: false,
          keyedIsDivB: true,
          keyedIsPlain: false,
          unkeyedClass: 'unkeyed-b',
          unkeyedText: 'Unkeyed B',
          unkeyedIsDiv: false,
          unkeyedIsDivA: false,
          unkeyedIsDivB: true,
          replacedKeyed: true,
          replacedUnkeyed: true,
        });

        assertEquals(result.plainAgainSnap, {
          keyedClass: 'plain-again',
          keyedText: 'Plain Again',
          keyedIsDiv: false,
          keyedIsDivA: false,
          keyedIsDivB: false,
          keyedIsPlain: true,
          unkeyedClass: null,
          unkeyedText: null,
          unkeyedIsDiv: false,
          unkeyedIsDivA: false,
          unkeyedIsDivB: false,
          replacedKeyed: true,
        });
      },
    );

    await t.step(
      'Phase 4 buckets incompatible constructors sharing localName separately and preserves matching identities',
      async () => {
        await loadTestPage(ctx.page, {
          code: `
          class CustomDivOne extends HTMLPropsMixin(HTMLDivElement) {}
          CustomDivOne.define('phase4-div-one', { extends: 'div' });

          class CustomDivTwo extends HTMLPropsMixin(HTMLDivElement) {}
          CustomDivTwo.define('phase4-div-two', { extends: 'div' });

          class Phase4MixedHost extends HTMLPropsMixin(HTMLElement, {
            reordered: prop(false),
          }) {
            render() {
              const plain = document.createElement('div');
              plain.className = this.reordered ? 'plain-2' : 'plain-1';
              plain.textContent = this.reordered ? 'P2' : 'P1';
              const one = new CustomDivOne({ className: this.reordered ? 'one-2' : 'one-1', textContent: 'One' });
              const two = new CustomDivTwo({ className: this.reordered ? 'two-2' : 'two-1', textContent: 'Two' });
              return this.reordered ? [two, plain, one] : [plain, one, two];
            }
          }
          Phase4MixedHost.define('phase4-mixed-host');

          const host = new Phase4MixedHost();
          document.body.appendChild(host);
          (window as any).testHost = host;
        `,
        });

        const result = await ctx.page.evaluate(async () => {
          const host = (window as any).testHost;
          const [origPlain, origOne, origTwo] = Array.from(host.children) as HTMLElement[];

          host.reordered = true;
          await Promise.resolve();

          const [after0, after1, after2] = Array.from(host.children) as HTMLElement[];
          return {
            sameTwo: after0 === origTwo,
            samePlain: after1 === origPlain,
            sameOne: after2 === origOne,
            classes: [after0.className, after1.className, after2.className],
          };
        });

        assertEquals(result, {
          sameTwo: true,
          samePlain: true,
          sameOne: true,
          classes: ['two-2', 'plain-2', 'one-2'],
        });
      },
    );

    await teardownBrowser(ctx);
  },
});
