import { getObservedAttributes } from './attributes.ts';
import { PropsController } from './controller.ts';
import { HTML_PROPS_MIXIN, PROPS_CONTROLLER } from './internal.ts';
import { isPropConfig, PROP_BRAND } from './prop.ts';
import type { RefObject } from './ref.ts';
import type {
  Constructor,
  InferConstructorProps,
  InferProps,
  PropsConfig,
  PropsConfigValidator,
  StyleProp,
} from './types.ts';

export interface HTMLPropsElementConstructor<
  T extends Constructor,
  P = {},
  IP = P,
> {
  shadowRootOptions?: ShadowRootInit;
  new (
    props?: Omit<Partial<InstanceType<T>>, 'style' | 'children'> & {
      style?: StyleProp;
      ref?: RefObject<any> | ((el: InstanceType<T>) => void);
      children?: any;
      content?: any;
    } & P,
    ...args: any[]
  ): InstanceType<T> & IP & {
    connectedCallback(): void;
    disconnectedCallback(): void;
    mountedCallback?(): void;
    unmountedCallback?(): void;
    update?(...args: any[]): any;
    defaultUpdate(): void;
    forceUpdate(): void;
    requestUpdate(...args: any[]): any;
    render(): any;
  };
  define(
    tagName: string,
    options?: any,
  ): HTMLPropsElementConstructor<T, P, IP> & Pick<T, keyof T>;
}

// Captures ShadowRoots attached via this.attachShadow() inside a Base class constructor
// before HTMLPropsElement finishes super() and creates its PropsController.
const pendingShadowRoots = new WeakMap<object, ShadowRoot>();

/**
 * Resolve the nearest non-`HTMLPropsMixin` ancestor constructor by walking up from `Base`.
 * Used to distinguish third-party `Base`-owned lifecycle methods (`render`, `update`) and
 * `shadowRootOptions` from `HTMLPropsMixin`-owned ones while preserving nested mixin inheritance.
 */
function getForeignBaseConstructor(Base: Constructor): Function | null {
  let current: unknown = Base;
  while (typeof current === 'function' && HTML_PROPS_MIXIN in current) {
    current = Object.getPrototypeOf(current);
  }
  return typeof current === 'function' ? current : null;
}

export function HTMLPropsMixin<
  T extends Constructor,
  C extends PropsConfig<InstanceType<T>>,
>(
  Base: T,
  config: C & PropsConfigValidator<InstanceType<T>, C>,
):
  & HTMLPropsElementConstructor<T, InferConstructorProps<C>, InferProps<C>>
  & Pick<T, keyof T>;

export function HTMLPropsMixin<T extends Constructor, P = {}>(
  Base: T,
): HTMLPropsElementConstructor<T, P, P> & Pick<T, keyof T>;

export function HTMLPropsMixin<T extends Constructor, POrConfig = {}>(
  Base: T,
  config?: POrConfig,
): HTMLPropsElementConstructor<T, any> & Pick<T, keyof T> {
  const foreignBaseCtor = getForeignBaseConstructor(Base);
  const foreignBaseProto = (foreignBaseCtor?.prototype ?? null) as object | null;

  class HTMLPropsElement extends Base {
    // Marker to identify classes created by HTMLPropsMixin
    static [HTML_PROPS_MIXIN] = true;

    // Optional class-level declarative Shadow DOM options (e.g., `{ mode: 'open' }`).
    // Declared without an initializer so inherited static definitions on Base are not shadowed.
    declare static shadowRootOptions?: ShadowRootInit;

    // Single Symbol property to avoid any conflicts
    declare [PROPS_CONTROLLER]: PropsController;

    static define(tagName: string, options?: any) {
      customElements.define(tagName, this as any, options);
      return this;
    }

    static get observedAttributes() {
      const baseAttrs = Reflect.get(Base, 'observedAttributes', this) as string[] | undefined;
      const propsConfig = (this as any).__propsConfig as PropsConfig | undefined;
      const ownAttrs = getObservedAttributes(propsConfig);
      if (!baseAttrs || baseAttrs.length === 0) {
        return ownAttrs;
      }
      return Array.from(new Set([...baseAttrs, ...ownAttrs]));
    }

    constructor(...args: any[]) {
      // @ts-ignore
      if ('props' in Base) {
        super(...args);
      } else {
        super();
      }

      const props = args[0] ?? {};

      // Create controller with props config
      const propsConfig = (this.constructor as any).__propsConfig as PropsConfig || {};

      // Preserve any ShadowRoot already attached by a Base constructor or parent mixin
      const pendingShadowRoot = pendingShadowRoots.get(this) ?? null;
      if (pendingShadowRoot) {
        pendingShadowRoots.delete(this);
      }
      const existingShadowRoot = this[PROPS_CONTROLLER]?.getShadowRoot() ?? pendingShadowRoot;

      this[PROPS_CONTROLLER] = new PropsController(
        this,
        propsConfig,
        props,
        existingShadowRoot,
        foreignBaseProto,
      );

      // Handle class-level declarative Shadow DOM (`static shadowRootOptions`) only when
      // defined by an HTMLPropsMixin class/subclass (not inherited from a third-party Base like LitElement).
      const ctor = this.constructor as { shadowRootOptions?: ShadowRootInit };
      const foreignShadowRootOptions = (foreignBaseCtor as { shadowRootOptions?: ShadowRootInit } | null)
        ?.shadowRootOptions;
      if (
        ctor.shadowRootOptions &&
        ctor.shadowRootOptions !== foreignShadowRootOptions &&
        !existingShadowRoot &&
        !this.shadowRoot
      ) {
        this.attachShadow(ctor.shadowRootOptions);
      }
    }

    override attachShadow(init: ShadowRootInit): ShadowRoot {
      const root = super.attachShadow(init);
      if (this[PROPS_CONTROLLER]) {
        this[PROPS_CONTROLLER].setShadowRoot(root);
      } else {
        pendingShadowRoots.set(this, root);
      }
      return root;
    }

    override connectedCallback() {
      if ((this as any).__html_props_phantom) return;

      // 1. Apply deferred DOM props (style, dataset, inline events, rest props) on first connection
      this[PROPS_CONTROLLER].applyInitialProps(this);

      // 2. Apply Light DOM content so slots see it (for Lit/FAST wrappers)
      this[PROPS_CONTROLLER].applyLightDomContent(this);

      // Re-apply deferred <select> value/selectedIndex now that option children are mounted
      if (this.localName === 'select') {
        const props = this[PROPS_CONTROLLER].props;
        if ('value' in props && props.value !== undefined) {
          const nextValue = String(props.value);
          if ((this as unknown as HTMLSelectElement).value !== nextValue) {
            (this as unknown as HTMLSelectElement).value = nextValue;
          }
        }
        if ('selectedIndex' in props && props.selectedIndex !== undefined) {
          const nextIndex = props.selectedIndex as number;
          if ((this as unknown as HTMLSelectElement).selectedIndex !== nextIndex) {
            (this as unknown as HTMLSelectElement).selectedIndex = nextIndex;
          }
        }
      }

      // 3. Call super.connectedCallback (Lit/FAST will initialize and render)
      // @ts-ignore
      if (super.connectedCallback) super.connectedCallback();

      // 4. Apply ref now that element is fully connected
      this[PROPS_CONTROLLER].applyRef(this, this[PROPS_CONTROLLER].props.ref);

      // 5. Set up effects AFTER super (so Lit/FAST is initialized)
      this[PROPS_CONTROLLER].onConnected();

      if ((this as any).mountedCallback) {
        // Call mountedCallback in microtask to ensure full DOM tree is ready.
        // This allows parent components to finish their forceUpdate/render cycle
        // before children try to update parent props.
        const mountId = this[PROPS_CONTROLLER].nextMountId();
        queueMicrotask(() => {
          if (this.isConnected && this[PROPS_CONTROLLER].isCurrentMount(mountId)) {
            (this as any).mountedCallback();
          }
        });
      }
    }

    override disconnectedCallback() {
      // @ts-ignore
      if (super.disconnectedCallback) super.disconnectedCallback();

      if ((this as any).__html_props_phantom) return;

      this[PROPS_CONTROLLER].onDisconnected();

      if ((this as any).unmountedCallback) {
        (this as any).unmountedCallback();
      }
    }

    override attributeChangedCallback(
      name: string,
      oldVal: string | null,
      newVal: string | null,
    ) {
      // @ts-ignore
      if (super.attributeChangedCallback) {
        super.attributeChangedCallback(name, oldVal, newVal);
      }
      // Controller may not exist yet during parent constructor execution
      this[PROPS_CONTROLLER]?.attributeChangedCallback(name, oldVal, newVal);
    }

    requestUpdate(...args: unknown[]): unknown {
      // If parent has requestUpdate (e.g., Lit or a parent HTMLPropsMixin),
      // delegate with all arguments and return its result.
      // @ts-ignore
      if (super.requestUpdate) {
        // @ts-ignore
        return super.requestUpdate(...args);
      }
      // Controller may not exist yet during parent constructor execution
      this[PROPS_CONTROLLER]?.requestUpdate();
      return undefined;
    }

    defaultUpdate() {
      // @ts-ignore
      if (super.defaultUpdate) {
        // @ts-ignore
        super.defaultUpdate();
        if (HTML_PROPS_MIXIN in Base) return;
      }
      this[PROPS_CONTROLLER]?.defaultUpdate();
    }

    forceUpdate() {
      // @ts-ignore
      if (super.forceUpdate) {
        // @ts-ignore
        super.forceUpdate();
        if (HTML_PROPS_MIXIN in Base) return;
      }
      this[PROPS_CONTROLLER]?.forceUpdate();
    }
  }

  // Only define the declarative `content` getter/setter when Base.prototype does not already
  // expose a native `content` property (e.g., HTMLTemplateElement.prototype.content or
  // HTMLMetaElement.prototype.content).
  if (!Base.prototype || !('content' in Base.prototype)) {
    Object.defineProperty(HTMLPropsElement.prototype, 'content', {
      get() {
        return this[PROPS_CONTROLLER]?.props?.content;
      },
      set(value: any) {
        if (this[PROPS_CONTROLLER]) {
          this[PROPS_CONTROLLER].props.content = value;
          this[PROPS_CONTROLLER].updateContent(this);
        }
      },
      configurable: true,
    });
  }

  if (config && typeof config === 'object') {
    const parentConfig = (Base as any).__propsConfig || {};
    const mergedConfig: Record<string, any> = { ...parentConfig };

    // Smart merge: if parent has a PropConfig object and child provides a plain value,
    // treat it as overriding just the default, not the entire config
    for (const [key, value] of Object.entries(config)) {
      const parentValue = parentConfig[key];
      const isParentPropConfig = isPropConfig(parentValue);
      const isChildPropConfig = isPropConfig(value);

      if (isParentPropConfig && !isChildPropConfig) {
        // Child provides a plain value -> override just the default, preserving brand & options
        mergedConfig[key] = { ...parentValue, [PROP_BRAND]: true, default: value };
      } else {
        // Child provides a full PropConfig or parent doesn't have one
        mergedConfig[key] = value;
      }
    }

    (HTMLPropsElement as any).__propsConfig = mergedConfig;
  }

  return HTMLPropsElement as any;
}
