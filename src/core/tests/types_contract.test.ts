/**
 * Compile-time TypeScript contract tests for `@html-props/core` public v1 types.
 *
 * Verified by both `deno task check` and `deno task test`. Every `@ts-expect-error`
 * directive must fail compilation if the underlying type contract regresses.
 *
 * @module
 */

import { assertEquals } from '@std/assert';
import {
  createRef,
  type CSSStyleObject,
  type HTMLProps,
  HTMLPropsMixin,
  type InferConstructorProps,
  type InferProps,
  prop,
  ref,
  type RefObject,
  type StyleProp,
} from '../mod.ts';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

function assertType<_T extends true>(): void {}

interface User {
  id: number;
  name: string;
}

/**
 * Compile-time-only assertions (never invoked at runtime so DOM constructors and
 * invalid calls guarded by `@ts-expect-error` do not execute in Deno).
 */
function _compileTimeCoreContracts(divInstance: HTMLDivElement): void {
  // ===========================================================================
  // 1. Required PropConfig (without default) vs optional prop(default)
  // ===========================================================================
  class MixedPropsElement extends HTMLPropsMixin(HTMLElement, {
    label: { type: String },
    retries: { type: Number },
    active: { type: Boolean, attribute: true },
    count: prop(0),
    subtitle: prop('none'),
  }) {}

  // Valid: all required PropConfigs supplied; optional prop(default) omitted or provided
  const validMinimal = new MixedPropsElement({
    label: 'Submit',
    retries: 3,
    active: true,
  });
  const validFull = new MixedPropsElement({
    label: 'Submit',
    retries: 3,
    active: false,
    count: 10,
    subtitle: 'ready',
  });
  void validFull;

  // Instance property types infer accurately
  assertType<Equal<typeof validMinimal.label, string>>();
  assertType<Equal<typeof validMinimal.retries, number>>();
  assertType<Equal<typeof validMinimal.active, boolean>>();
  assertType<Equal<typeof validMinimal.count, number>>();
  assertType<Equal<typeof validMinimal.subtitle, string>>();

  // @ts-expect-error required PropConfigs without default must be provided when passing props object
  new MixedPropsElement({});

  // @ts-expect-error missing required `retries` and `active` props
  new MixedPropsElement({ label: 'Only label' });

  // @ts-expect-error wrong type for required `label` prop
  new MixedPropsElement({ label: 42, retries: 1, active: true });

  // @ts-expect-error wrong type for optional `count` prop
  new MixedPropsElement({ label: 'Ok', retries: 1, active: true, count: 'ten' });

  // @ts-expect-error instance property rejects wrong type
  validMinimal.count = 'wrong';
  // @ts-expect-error instance property rejects wrong type
  validMinimal.label = 123;

  // Component with only optional prop(default) allows `{}` and no-arg construction
  class OptionalOnlyElement extends HTMLPropsMixin(HTMLElement, {
    count: prop(0),
    enabled: prop(false),
    tag: prop('info'),
  }) {}

  const optDefault = new OptionalOnlyElement();
  const optEmpty = new OptionalOnlyElement({});
  const optPartial = new OptionalOnlyElement({ count: 5 });
  void optDefault;
  void optEmpty;
  void optPartial;

  // @ts-expect-error wrong type for optional boolean prop
  new OptionalOnlyElement({ enabled: 'yes' });

  // Verify InferProps and InferConstructorProps directly
  const sampleConfig = {
    requiredTitle: { type: String },
    optionalCount: prop(0),
  };
  type SampleInstanceProps = InferProps<typeof sampleConfig>;
  type SampleCtorProps = InferConstructorProps<typeof sampleConfig>;
  assertType<Equal<SampleInstanceProps['requiredTitle'], string>>();
  assertType<Equal<SampleInstanceProps['optionalCount'], number>>();
  const validCtor: SampleCtorProps = { requiredTitle: 'hi' };
  void validCtor;
  // @ts-expect-error requiredTitle is required in InferConstructorProps
  const invalidCtor: SampleCtorProps = { optionalCount: 1 };
  void invalidCtor;

  // ===========================================================================
  // 2. Union and nullable prop type inference
  // ===========================================================================
  class UnionNullableElement extends HTMLPropsMixin(HTMLElement, {
    mode: prop<'light' | 'dark'>('light'),
    user: prop<User | null>(null, { type: Object }),
    maybeCount: prop<number | null>(null, { type: Number }),
    typedNullConfig: { type: Number, default: null },
    items: prop<string[]>([], { type: Array }),
  }) {}

  const unionEl = new UnionNullableElement({
    mode: 'dark',
    user: { id: 1, name: 'Ada' },
    maybeCount: 42,
    typedNullConfig: 7,
    items: ['a', 'b'],
  });

  assertType<Equal<typeof unionEl.mode, 'light' | 'dark'>>();
  assertType<Equal<typeof unionEl.user, User | null>>();
  assertType<Equal<typeof unionEl.maybeCount, number | null>>();
  assertType<Equal<typeof unionEl.typedNullConfig, number | null>>();
  assertType<Equal<typeof unionEl.items, string[]>>();

  // Nullable props accept null
  new UnionNullableElement({ user: null, maybeCount: null, typedNullConfig: null });

  // @ts-expect-error union prop rejects values outside the union
  new UnionNullableElement({ mode: 'sepia' });
  // @ts-expect-error nullable object prop rejects incompatible shape
  new UnionNullableElement({ user: { id: 'not-a-number', name: 'Ada' } });
  // @ts-expect-error nullable number prop rejects string
  new UnionNullableElement({ maybeCount: '42' });
  // @ts-expect-error object PropConfig with type: Number and default: null rejects string
  new UnionNullableElement({ typedNullConfig: 'nope' });
  // @ts-expect-error typed array prop rejects wrong element type
  new UnionNullableElement({ items: [1, 2, 3] });

  // ===========================================================================
  // 3. Native properties reject invalid types (mixin config & constructor props)
  // ===========================================================================
  class NativeButtonElement extends HTMLPropsMixin(HTMLButtonElement, {
    disabled: false,
    tabIndex: 0,
    type: 'button',
  }) {}

  const btn = new NativeButtonElement({
    disabled: true,
    tabIndex: 1,
    id: 'primary-btn',
    textContent: 'Click me',
  });
  void btn;

  // @ts-expect-error native `disabled` must be boolean
  new NativeButtonElement({ disabled: 'true' });
  // @ts-expect-error native `tabIndex` must be number
  new NativeButtonElement({ tabIndex: '0' });
  // @ts-expect-error native `id` must be string
  new NativeButtonElement({ id: 42 });

  class _BadNativeDisabledConfig extends HTMLPropsMixin(HTMLButtonElement, {
    // @ts-expect-error native property default in mixin config must match native type
    disabled: 'not-a-boolean',
  }) {}
  void _BadNativeDisabledConfig;

  class _BadNativeTabIndexConfig extends HTMLPropsMixin(HTMLElement, {
    // @ts-expect-error native property default in mixin config must match native type
    tabIndex: 'not-a-number',
  }) {}
  void _BadNativeTabIndexConfig;

  // ===========================================================================
  // 4. `style` prop: CSS custom properties (--*) and CSSStyleDeclaration
  // ===========================================================================
  const cssObj: CSSStyleObject = {
    display: 'flex',
    backgroundColor: 'rebeccapurple',
    color: 'white',
    '--accent': 'crimson',
    '--gap-size': '1rem',
    '--optional-var': undefined,
  };
  const styleAsObj: StyleProp = cssObj;
  const styleAsStr: StyleProp = 'display: flex; --accent: crimson;';
  void styleAsObj;
  void styleAsStr;

  const _invalidCssStandard: CSSStyleObject = {
    // @ts-expect-error CSSStyleDeclaration property rejects non-string value
    color: 123,
  };
  void _invalidCssStandard;

  const _invalidCssCustomVar: CSSStyleObject = {
    // @ts-expect-error CSS custom property (--*) must be string or undefined
    '--accent': 123,
  };
  void _invalidCssCustomVar;

  const _invalidCssUnknownProp: CSSStyleObject = {
    // @ts-expect-error non-standard, non-custom-property CSS key is rejected
    nonExistentCssProperty: 'value',
  };
  void _invalidCssUnknownProp;

  // @ts-expect-error StyleProp rejects numbers
  const _invalidStyleProp: StyleProp = 42;
  void _invalidStyleProp;

  const divHtmlProps: HTMLProps<HTMLDivElement> = {
    id: 'box',
    style: {
      display: 'grid',
      '--surface': '#fff',
    },
  };
  void divHtmlProps;

  class StyledElement extends HTMLPropsMixin(HTMLElement, {
    style: {
      display: 'flex',
      '--accent': 'rebeccapurple',
    },
  }) {}

  new StyledElement({
    style: {
      color: 'navy',
      '--accent': 'teal',
      '--muted': undefined,
    },
  });
  new StyledElement({ style: 'color: navy; --accent: teal;' });

  // @ts-expect-error constructor style rejects invalid value for standard CSS property
  new StyledElement({ style: { display: 100 } });
  // @ts-expect-error constructor style rejects invalid value for CSS custom property
  new StyledElement({ style: { '--accent': true } });
  // @ts-expect-error constructor style rejects non-object/non-string values
  new StyledElement({ style: 999 });

  // ===========================================================================
  // 5. ref<T>() and callback ref typing
  // ===========================================================================
  const buttonRef = ref<HTMLButtonElement>();
  assertType<Equal<typeof buttonRef, RefObject<HTMLButtonElement>>>();
  assertType<Equal<typeof buttonRef.current, HTMLButtonElement | null>>();

  const inputRef = ref<HTMLInputElement>(null);
  assertType<Equal<typeof inputRef, RefObject<HTMLInputElement>>>();

  const deprecatedRef = createRef<HTMLDivElement>();
  assertType<Equal<typeof deprecatedRef, RefObject<HTMLDivElement>>>();

  // @ts-expect-error RefObject<HTMLButtonElement>.current rejects HTMLDivElement
  buttonRef.current = divInstance;

  // RefObject passed to mixin element constructor
  new NativeButtonElement({ ref: buttonRef });

  // Callback ref infers the element instance type from the base class
  new NativeButtonElement({
    ref: (el) => {
      assertType<Equal<typeof el, HTMLButtonElement>>();
      const _disabled: boolean = el.disabled;
      void _disabled;
      // @ts-expect-error HTMLButtonElement does not have `nonExistentProp`
      void el.nonExistentProp;
    },
  });

  // @ts-expect-error callback ref expecting incompatible HTMLInputElement on HTMLButtonElement base
  new NativeButtonElement({ ref: (el: HTMLInputElement) => void el.selectionStart });

  // @ts-expect-error ref rejects plain strings
  new NativeButtonElement({ ref: 'not-a-ref' });

  // @ts-expect-error ref rejects numbers
  new NativeButtonElement({ ref: 123 });

  // ===========================================================================
  // 6. Third-party Web Component base class wrapping (requestUpdate / update)
  // ===========================================================================
  class ThirdPartyBase extends HTMLElement {
    label = '';
    requestUpdate(_name?: PropertyKey, _oldValue?: unknown): Promise<boolean> {
      return Promise.resolve(true);
    }
    update(_changedProperties: Map<PropertyKey, unknown>): void {}
    render(): unknown {
      return null;
    }
  }

  const WrappedThirdParty = HTMLPropsMixin(ThirdPartyBase);
  const wrappedEl = new WrappedThirdParty({ label: 'Hello', content: 'Slot' });
  const reqResult: Promise<boolean> = wrappedEl.requestUpdate('label', '');
  void reqResult;
}

void _compileTimeCoreContracts;

Deno.test('@html-props/core type contracts: runtime verification of prop() and ref() helpers', () => {
  const descriptor = prop<'light' | 'dark'>('light', { attribute: true });
  assertEquals(descriptor.default, 'light');
  assertEquals(descriptor.attribute, true);

  const r = ref<HTMLButtonElement>();
  assertEquals(r.current, null);

  const legacy = createRef<HTMLDivElement>();
  assertEquals(legacy.current, null);
});
