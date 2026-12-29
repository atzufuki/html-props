/**
 * Signals Tests (Playwright)
 *
 * Tests for signal, computed, effect, batch, untracked, and readonly.
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from '@std/assert';
import { computed, type ReadonlySignal, signal } from '../mod.ts';
import { loadTestPage, setupBrowser, teardownBrowser, TEST_OPTIONS, type TestContext } from '../../test-utils/mod.ts';

let ctx: TestContext;

Deno.test({
  name: 'Signals Tests',
  ...TEST_OPTIONS,

  async fn(t) {
    // Setup browser once for all tests
    ctx = await setupBrowser();

    await t.step('signal: get/set', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const count = signal(0);
          const initial = count();
          count.set(5);
          const afterSet = count();

          (window as any).result = { initial, afterSet };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.initial, 0);
      assertEquals(result.afterSet, 5);
    });

    await t.step('signal: update method', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const count = signal(1);
          count.update((v) => v + 1);
          const afterIncrement = count();
          count.update((v) => v * 10);
          const afterMultiply = count();

          (window as any).result = { afterIncrement, afterMultiply };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.afterIncrement, 2);
      assertEquals(result.afterMultiply, 20);
    });

    await t.step('effect: runs on signal change', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const count = signal(0);
          let triggered = 0;
          effect(() => {
            count();
            triggered++;
          });
          count.set(1);
          count.set(2);

          (window as any).result = { triggered };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.triggered, 3);
    });

    await t.step('effect: runs once with multiple deps', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const count = signal(0);
          const doubleCount = computed(() => count() * 2);
          const tripleCount = computed(() => count() * 3);
          let triggered = 0;
          effect(() => {
            count();
            doubleCount();
            tripleCount();
            triggered++;
          });
          count.set(1);

          (window as any).result = { triggered };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.triggered, 2);
    });

    await t.step('effect: cleanup removes effect from subscribers', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const s = signal(0);
          let runs = 0;
          const dispose = effect(() => {
            s();
            runs++;
          });
          const runsAfterInit = runs;
          dispose();
          s.set(1);
          const runsAfterDispose = runs;

          (window as any).result = { runsAfterInit, runsAfterDispose };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runsAfterInit, 1);
      assertEquals(result.runsAfterDispose, 1);
    });

    await t.step('effect: cleanup function is called before re-run and on dispose', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const s = signal(0);
          let cleanups = 0;
          let runs = 0;
          const dispose = effect(() => {
            s();
            runs++;
            return () => {
              cleanups++;
            };
          });
          const runsAfterInit = runs;
          const cleanupsAfterInit = cleanups;

          s.set(1);
          const runsAfterChange = runs;
          const cleanupsAfterChange = cleanups;

          dispose();
          const cleanupsAfterDispose = cleanups;

          (window as any).result = {
            runsAfterInit,
            cleanupsAfterInit,
            runsAfterChange,
            cleanupsAfterChange,
            cleanupsAfterDispose,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runsAfterInit, 1);
      assertEquals(result.cleanupsAfterInit, 0);
      assertEquals(result.runsAfterChange, 2);
      assertEquals(result.cleanupsAfterChange, 1);
      assertEquals(result.cleanupsAfterDispose, 2);
    });

    await t.step('effect: abort signal cancels effect', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const s = signal(0);
          let runs = 0;
          const controller = new AbortController();
          effect(() => {
            s();
            runs++;
          }, { signal: controller.signal });
          const runsAfterInit = runs;

          s.set(1);
          const runsAfterChange = runs;

          controller.abort();
          s.set(2);
          const runsAfterAbort = runs;

          (window as any).result = { runsAfterInit, runsAfterChange, runsAfterAbort };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runsAfterInit, 1);
      assertEquals(result.runsAfterChange, 2);
      assertEquals(result.runsAfterAbort, 2);
    });

    await t.step('effect: already aborted signal does not run effect', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const controller = new AbortController();
          controller.abort();
          const s = signal(0);
          let runs = 0;
          effect(() => {
            s();
            runs++;
          }, { signal: controller.signal });

          (window as any).result = { runs };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runs, 0);
    });

    await t.step('computed: updates when dependencies change', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(2);
          const b = signal(3);
          const sum = computed(() => a() + b());
          const initial = sum();
          a.set(5);
          const afterChange = sum();

          (window as any).result = { initial, afterChange };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.initial, 5);
      assertEquals(result.afterChange, 8);
    });

    await t.step('batch: effects run once after batch', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(1);
          const b = signal(2);
          let runs = 0;
          effect(() => {
            a();
            b();
            runs++;
          });
          batch(() => {
            a.set(10);
            b.set(20);
            b.set(30);
          });

          (window as any).result = { runs };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runs, 2);
    });

    await t.step('untracked: does not track dependencies', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(1);
          let runs = 0;
          effect(() => {
            // This access is untracked
            untracked(() => a());
            runs++;
          });
          a.set(2);
          const runsAfterChange = runs;

          // Also works with direct signal
          const untrackedValue = untracked(a);

          (window as any).result = { runsAfterChange, untrackedValue };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runsAfterChange, 1);
      assertEquals(result.untrackedValue, 2);
    });

    await t.step('readonly: cannot set', async () => {
      await ctx.page.reload();
      await loadTestPage(ctx.page, {
        code: `
          const s = signal(1);
          const r = readonly(s);
          const value = r();
          const hasSet = typeof r.set === 'function';

          (window as any).result = { value, hasSet };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.value, 1);
      assertEquals(result.hasSet, false);
    });

    await t.step('issue #55: multiple writes within one effect in a notification cycle converge', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const status = signal('idle');
          const trigger = signal(0);
          const shown: string[] = [];

          effect(() => {
            shown.push(status());
          });

          effect(() => {
            if (trigger() > 0) {
              status.set('loading');
              status.set('done');
            }
          });

          trigger.set(1);

          (window as any).result = {
            shown,
            finalStatus: status(),
            lastShown: shown[shown.length - 1],
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.finalStatus, 'done');
      assertEquals(result.lastShown, 'done');
    });

    await t.step('issue #55: subsequent writes across multiple effects converge to latest value', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const trigger = signal(0);
          const status = signal('init');
          const seen: string[] = [];

          effect(() => {
            seen.push(status());
          });

          effect(() => {
            if (trigger() === 1) {
              status.set('first');
            }
          });

          effect(() => {
            if (trigger() === 1) {
              status.set('second');
            }
          });

          trigger.set(1);

          (window as any).result = {
            seen,
            finalStatus: status(),
            lastSeen: seen[seen.length - 1],
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.finalStatus, 'second');
      assertEquals(result.lastSeen, 'second');
    });

    await t.step('effect: converging self-triggering updates settle properly', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const count = signal(0);
          const history: number[] = [];

          effect(() => {
            const v = count();
            history.push(v);
            if (v < 3) {
              count.set(v + 1);
            }
          });

          (window as any).result = { finalCount: count(), history };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.finalCount, 3);
      assertEquals(result.history, [0, 1, 2, 3]);
    });

    await t.step('computed: returns ReadonlySignal, evaluates lazily, and caches', async () => {
      // Compile-time type check that computed() returns ReadonlySignal<T>
      const s = signal(2);
      const c: ReadonlySignal<number> = computed(() => s() * 2);
      // @ts-expect-error computed returns ReadonlySignal without .set
      const _noSet: unknown = c.set;
      void _noSet;

      await loadTestPage(ctx.page, {
        code: `
          const a = signal(2);
          let computeRuns = 0;
          const doubled = computed(() => {
            computeRuns++;
            return a() * 2;
          });

          const runsBeforeRead = computeRuns;
          const hasSet = 'set' in doubled;
          const hasUpdate = 'update' in doubled;

          const firstRead = doubled();
          const runsAfterFirstRead = computeRuns;

          const secondRead = doubled.get();
          const runsAfterSecondRead = computeRuns;

          // Updating upstream while unobserved does not evaluate eagerly
          a.set(5);
          a.set(10);
          const runsBeforeNextRead = computeRuns;

          const thirdRead = doubled();
          const runsAfterThirdRead = computeRuns;

          (window as any).result = {
            runsBeforeRead,
            hasSet,
            hasUpdate,
            firstRead,
            runsAfterFirstRead,
            secondRead,
            runsAfterSecondRead,
            runsBeforeNextRead,
            thirdRead,
            runsAfterThirdRead,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.runsBeforeRead, 0);
      assertEquals(result.hasSet, false);
      assertEquals(result.hasUpdate, false);
      assertEquals(result.firstRead, 4);
      assertEquals(result.runsAfterFirstRead, 1);
      assertEquals(result.secondRead, 4);
      assertEquals(result.runsAfterSecondRead, 1);
      assertEquals(result.runsBeforeNextRead, 1);
      assertEquals(result.thirdRead, 20);
      assertEquals(result.runsAfterThirdRead, 2);
    });

    await t.step('computed: diamond dependency is glitch-free and short-circuits equal values', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(1);
          const b = computed(() => a() * 2);
          const c = computed(() => a() * 3);
          let dRuns = 0;
          const d = computed(() => {
            dRuns++;
            return b() + c();
          });

          const observed: number[] = [];
          effect(() => {
            observed.push(d());
          });

          a.set(2);
          a.set(3);

          // Value-equality short-circuiting through chained computeds
          const n = signal(1);
          let isEvenRuns = 0;
          const isEven = computed(() => {
            isEvenRuns++;
            return n() % 2 === 0;
          });
          let labelRuns = 0;
          const label = computed(() => {
            labelRuns++;
            return isEven() ? 'even' : 'odd';
          });
          let labelEffectRuns = 0;
          effect(() => {
            label();
            labelEffectRuns++;
          });

          n.set(3); // still odd -> label & effect must not re-run
          n.set(5); // still odd -> label & effect must not re-run
          const labelRunsStillOdd = labelRuns;
          const effectRunsStillOdd = labelEffectRuns;

          n.set(4); // now even -> label & effect re-run once
          const finalLabel = label();

          (window as any).result = {
            dRuns,
            observed,
            isEvenRuns,
            labelRunsStillOdd,
            effectRunsStillOdd,
            labelRuns,
            labelEffectRuns,
            finalLabel,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.dRuns, 3);
      assertEquals(result.observed, [5, 10, 15]);
      assertEquals(result.isEvenRuns, 4);
      assertEquals(result.labelRunsStillOdd, 1);
      assertEquals(result.effectRunsStillOdd, 1);
      assertEquals(result.labelRuns, 2);
      assertEquals(result.labelEffectRuns, 2);
      assertEquals(result.finalLabel, 'even');
    });

    await t.step('computed: unsubscribes from upstream when unobserved (no leak)', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const source = signal(1);
          let computeRuns = 0;
          const derived = computed(() => {
            computeRuns++;
            return source() * 10;
          });

          const seen: number[] = [];
          const dispose = effect(() => {
            seen.push(derived());
          });

          source.set(2);
          const runsWhileObserved = computeRuns;

          dispose();

          // Mutate source many times after disposing effect; derived must not recompute
          for (let i = 3; i <= 20; i++) {
            source.set(i);
          }
          const runsAfterDispose = computeRuns;

          // Reading directly still lazily produces fresh value
          const lazyRead = derived();
          const runsAfterLazyRead = computeRuns;

          (window as any).result = {
            seen,
            runsWhileObserved,
            runsAfterDispose,
            lazyRead,
            runsAfterLazyRead,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.seen, [10, 20]);
      assertEquals(result.runsWhileObserved, 2);
      assertEquals(result.runsAfterDispose, 2);
      assertEquals(result.lazyRead, 200);
      assertEquals(result.runsAfterLazyRead, 3);
    });

    await t.step('computed: dynamic dependencies avoid dead-branch glitches and recover from errors', async () => {
      await loadTestPage(ctx.page, {
        code: `
          // Dead-branch diamond must not evaluate dead branch
          const x = signal(2);
          const isPositive = computed(() => x() > 0);
          const inverse = computed(() => {
            if (x() === 0) throw new Error('division by zero');
            return 1 / x();
          });
          const safe = computed(() => (isPositive() ? inverse() : 0));

          const safeValues: number[] = [];
          effect(() => {
            safeValues.push(safe());
          });
          x.set(0); // Must not throw from inverse()
          x.set(4);

          // Error propagation and recovery
          const denom = signal(2);
          const ratio = computed(() => {
            if (denom() === 0) throw new Error('zero');
            return 10 / denom();
          });
          const ratioLog: string[] = [];
          effect(() => {
            try {
              ratioLog.push(String(ratio()));
            } catch (e: any) {
              ratioLog.push('err:' + e.message);
            }
          });
          denom.set(0);
          denom.set(5);

          // Self-referential computed throws cycle error
          let cycleError = '';
          const cyclic: any = computed(() => cyclic() + 1);
          try {
            cyclic();
          } catch (e: any) {
            cycleError = e.message;
          }

          (window as any).result = { safeValues, ratioLog, cycleError };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.safeValues, [0.5, 0, 0.25]);
      assertEquals(result.ratioLog, ['5', 'err:zero', '2']);
      assertStringIncludes(result.cycleError.toLowerCase(), 'cycle');
    });

    await t.step('computed: reflects updates inside batch immediately and notifies once on exit', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const a = signal(1);
          const b = computed(() => a() * 2);
          const observed: number[] = [];
          effect(() => {
            observed.push(b());
          });

          let midBatchValue = 0;
          batch(() => {
            a.set(5);
            midBatchValue = b();
            a.set(10);
          });

          (window as any).result = { midBatchValue, observed };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.midBatchValue, 10);
      assertEquals(result.observed, [2, 20]);
    });

    await t.step('untracked: does not leak tracking to outer effect in nested effects', async () => {
      await loadTestPage(ctx.page, {
        code: `
          const outerSig = signal(0);
          const innerSig = signal(0);
          const hiddenSig = signal(0);
          const hiddenComputed = computed(() => hiddenSig() * 2);

          let outerRuns = 0;
          let innerRuns = 0;
          let innerDispose: (() => void) | undefined;

          effect(() => {
            outerRuns++;
            outerSig();
            innerDispose?.();
            innerDispose = effect(() => {
              innerRuns++;
              untracked(() => hiddenSig());
              untracked(hiddenSig);
              untracked(hiddenComputed);
              // Subsequent read should still track inner effect
              innerSig();
            });
          });

          const outerAfterInit = outerRuns;
          const innerAfterInit = innerRuns;

          // Mutating hiddenSig must trigger NEITHER outer NOR inner effect
          hiddenSig.set(1);
          hiddenSig.set(2);
          const outerAfterHidden = outerRuns;
          const innerAfterHidden = innerRuns;

          // Mutating innerSig should only trigger inner effect, not outer
          innerSig.set(1);
          const outerAfterInner = outerRuns;
          const innerAfterInner = innerRuns;

          // Error inside untracked restores context cleanly
          const trackedAfterError = signal(0);
          let errEffectRuns = 0;
          effect(() => {
            errEffectRuns++;
            try {
              untracked(() => {
                throw new Error('untracked failure');
              });
            } catch {
              // ignore
            }
            trackedAfterError();
          });
          trackedAfterError.set(1);

          (window as any).result = {
            outerAfterInit,
            innerAfterInit,
            outerAfterHidden,
            innerAfterHidden,
            outerAfterInner,
            innerAfterInner,
            errEffectRuns,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.outerAfterInit, 1);
      assertEquals(result.innerAfterInit, 1);
      assertEquals(result.outerAfterHidden, 1);
      assertEquals(result.innerAfterHidden, 1);
      assertEquals(result.outerAfterInner, 1);
      assertEquals(result.innerAfterInner, 2);
      assertEquals(result.errEffectRuns, 2);
    });

    await t.step('batch: drains cascaded effects and restores state safely on thrown errors', async () => {
      await loadTestPage(ctx.page, {
        code: `
          // 1. Cascaded effects in batch
          const a = signal(0);
          const b = signal(0);
          const seenB: number[] = [];

          // Register observer of b BEFORE the effect that derives b from a
          effect(() => {
            seenB.push(b());
          });
          effect(() => {
            if (a() > 0) {
              b.set(a() * 10);
            }
          });

          batch(() => {
            a.set(1);
            a.set(2);
          });

          // 2. Error thrown in batch callback restores batching state
          const c = signal(0);
          const seenC: number[] = [];
          effect(() => {
            seenC.push(c());
          });

          let batchCallbackErr = '';
          try {
            batch(() => {
              c.set(1);
              throw new Error('batch body failed');
            });
          } catch (e: any) {
            batchCallbackErr = e.message;
          }
          // Subsequent updates must still work normally (not stuck batching)
          c.set(2);

          // 3. Error thrown in one effect during batch still runs sibling effects and restores state
          const d = signal(0);
          let siblingSeen = 0;
          effect(() => {
            if (d() === 1) throw new Error('effect failed');
          });
          effect(() => {
            siblingSeen = d();
          });

          let batchEffectErr = '';
          try {
            batch(() => {
              d.set(1);
            });
          } catch (e: any) {
            batchEffectErr = e.message;
          }
          const siblingAfterErr = siblingSeen;
          d.set(2);
          const siblingAfterRecovery = siblingSeen;

          (window as any).result = {
            seenB,
            finalB: b(),
            batchCallbackErr,
            seenC,
            batchEffectErr,
            siblingAfterErr,
            siblingAfterRecovery,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.finalB, 20);
      assertEquals(result.seenB[result.seenB.length - 1], 20);
      assertEquals(result.batchCallbackErr, 'batch body failed');
      assertEquals(result.seenC, [0, 1, 2]);
      assertEquals(result.batchEffectErr, 'effect failed');
      assertEquals(result.siblingAfterErr, 1);
      assertEquals(result.siblingAfterRecovery, 2);
    });

    await t.step('effect: cleanup errors are not silently swallowed on re-run or dispose', async () => {
      await loadTestPage(ctx.page, {
        code: `
          // Cleanup error on re-run
          const s = signal(0);
          let runs = 0;
          const dispose1 = effect(() => {
            const v = s();
            runs++;
            return () => {
              if (v === 0) throw new Error('rerun cleanup failed');
            };
          });

          let rerunErr = '';
          try {
            s.set(1);
          } catch (e: any) {
            rerunErr = e.message;
          }

          // Subsequent updates still work cleanly after cleanup error
          s.set(2);
          dispose1();

          // Cleanup error on dispose
          const s2 = signal(0);
          let runs2 = 0;
          const dispose2 = effect(() => {
            s2();
            runs2++;
            return () => {
              throw new Error('dispose cleanup failed');
            };
          });

          let disposeErr = '';
          try {
            dispose2();
          } catch (e: any) {
            disposeErr = e.message;
          }

          // Effect must remain disposed even though cleanup threw
          s2.set(1);

          (window as any).result = {
            rerunErr,
            runsAfterRecovery: runs,
            disposeErr,
            runs2AfterDispose: runs2,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertEquals(result.rerunErr, 'rerun cleanup failed');
      assertEquals(result.runsAfterRecovery, 2);
      assertEquals(result.disposeErr, 'dispose cleanup failed');
      assertEquals(result.runs2AfterDispose, 1);
    });

    await t.step('cycle guard: detects mutually recursive and self-looping effects and recovers', async () => {
      await loadTestPage(ctx.page, {
        code: `
          // 1. Mutually recursive effects
          const a = signal(0);
          const b = signal(0);
          const active = signal(false);

          const disposeA = effect(() => {
            const v = a();
            if (active()) b.set(v + 1);
          });
          const disposeB = effect(() => {
            const v = b();
            if (active()) a.set(v + 1);
          });

          let mutualErr = '';
          try {
            active.set(true);
          } catch (e: any) {
            mutualErr = e.message;
          }
          disposeA();
          disposeB();

          // 2. Self-looping effect
          const loop = signal(0);
          let selfErr = '';
          let disposeSelf: (() => void) | undefined;
          try {
            disposeSelf = effect(() => {
              loop.set(loop() + 1);
            });
          } catch (e: any) {
            selfErr = e.message;
          }
          disposeSelf?.();

          // 3. Scheduler recovers cleanly after cycle error
          const healthy = signal('before');
          const healthyLog: string[] = [];
          const healthyComputed = computed(() => healthy().toUpperCase());
          effect(() => {
            healthyLog.push(healthyComputed());
          });
          healthy.set('after');

          // 4. Wide fan-out (150 effects in a single wave) does not trip cycle guard
          const wide = signal(0);
          let wideHits = 0;
          for (let i = 0; i < 150; i++) {
            effect(() => {
              wide();
              wideHits++;
            });
          }
          wideHits = 0;
          wide.set(1);

          (window as any).result = {
            mutualErr,
            selfErr,
            healthyLog,
            wideHits,
          };
        `,
      });

      const result = await ctx.page.evaluate(() => (window as any).result);
      assertStringIncludes(result.mutualErr.toLowerCase(), 'cycle');
      assertStringIncludes(result.selfErr.toLowerCase(), 'cycle');
      assertEquals(result.healthyLog, ['BEFORE', 'AFTER']);
      assertEquals(result.wideHits, 150);
    });

    // Teardown
    await teardownBrowser(ctx);
  },
});
