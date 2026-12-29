/**
 * Compile-time TypeScript contract tests for `@html-props/signals` public v1 types.
 *
 * Verified by both `deno task check` and `deno task test`. Every `@ts-expect-error`
 * directive must fail compilation if the underlying type contract regresses.
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import { batch, computed, effect, readonly, type ReadonlySignal, type Signal, signal, untracked } from '../mod.ts';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

function assertType<_T extends true>(): void {}

/**
 * Compile-time-only assertions (never invoked at runtime so invalid calls guarded by
 * `@ts-expect-error` do not throw during `deno test`).
 */
function _compileTimeSignalsContracts(): void {
  // 1. signal<T>() returns Signal<T>
  const count = signal(0);
  assertType<Equal<typeof count, Signal<number>>>();
  assertType<Equal<ReturnType<typeof count>, number>>();
  assertType<Equal<ReturnType<typeof count.get>, number>>();

  count.set(1);
  count.update((prev) => {
    assertType<Equal<typeof prev, number>>();
    return prev + 1;
  });

  // @ts-expect-error signal<number>.set rejects non-number values
  count.set('not-a-number');
  // @ts-expect-error signal<number>.update rejects updater returning wrong type
  count.update((prev) => String(prev));

  // Union & nullable signal typing
  const status = signal<'idle' | 'loading' | null>(null);
  assertType<Equal<typeof status, Signal<'idle' | 'loading' | null>>>();
  status.set('loading');
  status.set(null);
  // @ts-expect-error union signal rejects out-of-union member
  status.set('unknown');

  // 2. computed() returns ReadonlySignal<T> (no .set() or .update())
  const doubled = computed(() => count() * 2);
  assertType<Equal<typeof doubled, ReadonlySignal<number>>>();
  assertType<Equal<ReturnType<typeof doubled>, number>>();
  assertType<Equal<ReturnType<typeof doubled.get>, number>>();

  // @ts-expect-error computed() returns ReadonlySignal without .set()
  doubled.set(4);
  // @ts-expect-error computed() returns ReadonlySignal without .update()
  doubled.update((prev: number) => prev + 1);
  // @ts-expect-error ReadonlySignal from computed() is not assignable to mutable Signal
  const _computedAsMutable: Signal<number> = doubled;
  void _computedAsMutable;

  // 3. readonly() returns ReadonlySignal<T> (no .set() or .update())
  const readOnlyCount = readonly(count);
  assertType<Equal<typeof readOnlyCount, ReadonlySignal<number>>>();
  assertType<Equal<ReturnType<typeof readOnlyCount>, number>>();
  assertType<Equal<ReturnType<typeof readOnlyCount.get>, number>>();

  // readonly() also accepts an existing ReadonlySignal<T>
  const readOnlyDoubled = readonly(doubled);
  assertType<Equal<typeof readOnlyDoubled, ReadonlySignal<number>>>();

  // @ts-expect-error readonly() returns ReadonlySignal without .set()
  readOnlyCount.set(10);
  // @ts-expect-error readonly() returns ReadonlySignal without .update()
  readOnlyCount.update((prev: number) => prev + 1);
  // @ts-expect-error ReadonlySignal from readonly() is not assignable to mutable Signal
  const _readonlyAsMutable: Signal<number> = readOnlyCount;
  void _readonlyAsMutable;

  // Mutable Signal<T> is assignable to ReadonlySignal<T>
  const asReadonly: ReadonlySignal<number> = count;
  assertType<Equal<typeof asReadonly, ReadonlySignal<number>>>();

  // 4. effect(), batch(), untracked() contracts
  const controller = new AbortController();
  const dispose = effect(() => {
    void doubled();
  }, { signal: controller.signal });
  assertType<Equal<typeof dispose, () => void>>();

  // @ts-expect-error effect options.signal must be an AbortSignal
  effect(() => {}, { signal: 'not-an-abort-signal' });

  const batchedResult = batch(() => 'done');
  assertType<Equal<typeof batchedResult, string>>();

  const untrackedFnResult = untracked(() => count() + 1);
  const untrackedSigResult = untracked(count);
  const untrackedReadonlyResult = untracked(doubled);
  assertType<Equal<typeof untrackedFnResult, number>>();
  assertType<Equal<typeof untrackedSigResult, number>>();
  assertType<Equal<typeof untrackedReadonlyResult, number>>();

  // @ts-expect-error untracked expects a function or ReadonlySignal
  untracked(123);
}

void _compileTimeSignalsContracts;

Deno.test('@html-props/signals type contracts: runtime verification of readonly and computed APIs', () => {
  const count = signal(2);
  const doubled: ReadonlySignal<number> = computed(() => count() * 2);
  const ro: ReadonlySignal<number> = readonly(count);

  assertEquals(doubled(), 4);
  assertEquals(doubled.get(), 4);
  assertEquals('set' in doubled, false);
  assertEquals('update' in doubled, false);

  assertEquals(ro(), 2);
  assertEquals(ro.get(), 2);
  assertEquals('set' in ro, false);
  assertEquals('update' in ro, false);

  const total = batch(() => {
    count.set(5);
    return untracked(doubled);
  });
  assertEquals(total, 10);
  assertEquals(ro(), 5);
});
