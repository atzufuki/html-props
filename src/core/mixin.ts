import { getObservedAttributes } from './attributes.ts';
import { PropsController } from './controller.ts';
import { HTML_PROPS_MIXIN, PROPS_CONTROLLER } from './internal.ts';
import { isPropConfig, PROP_BRAND } from './prop.ts';
import type { RefObject } from './ref.ts';
import type { Constructor, InferConstructorProps, InferProps, PropsConfig, PropsConfigValidator } from './types.ts';

export interface HTMLPropsElementConstructor<
  T extends Constructor,
  P = {},
  IP = P,
> {
  new (
    props?: Omit<Partial<InstanceType<T>>, 'style' | 'children'> & {
      style?: Partial<CSSStyleDeclaration> | string;
      ref?: RefObject<any> | ((el: InstanceType<T>) => void);
      children?: any;
      content?: any;
      shadow?: boolean | 'open' | 'closed' | ShadowRootInit;
    } & P,
    ...args: any[]
  ): InstanceType<T> & IP & {
    connectedCallback(): void;
    disconnectedCallback(): void;
    mountedCallback?(): void;
    unmountedCallback?(): void;
    update?(): void;
    defaultUpdate(): void;
    forceUpdate(): void;
    requestUpdate(): void;
    render(): any;
  };
  define(
    tagName: string,
    options?: any,
  ): HTMLPropsElementConstructor<T, P, IP> & Pick<T, keyof T>;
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
  class HTMLPropsElement extends Base {
    // Marker to identify classes created by HTMLPropsMixin
    static [HTML_PROPS_MIXIN] = true;

    // Single Symbol property to avoid any conflicts
    declare [PROPS_CONTROLLER]: PropsController;

    static define(tagName: string, options?: any) {
      customElements.define(tagName, this as any, options);
      return this;
    }

    static get observedAttributes() {
      const baseAttrs = (Base as { observedAttributes?: string[] }).observedAttributes;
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

      // Handle declarative shadow DOM option
      const shadowPropConfig = propsConfig.shadow;
      let defaultShadow: any = undefined;
      if (shadowPropConfig !== undefined) {
        if (isPropConfig(shadowPropConfig)) {
          defaultShadow = shadowPropConfig.default;
        } else {
          defaultShadow = shadowPropConfig;
        }
      }

      const existingShadowRoot = this[PROPS_CONTROLLER]?.getShadowRoot() ?? null;
      let shadowRoot: ShadowRoot | null = existingShadowRoot;
      const shadowOpt = props.shadow ?? (this.constructor as any).shadow ?? defaultShadow;
      if (shadowOpt && !shadowRoot && !this.shadowRoot) {
        const shadowInit = typeof shadowOpt === 'object'
          ? shadowOpt
          : { mode: (shadowOpt === 'closed' || shadowOpt === 'open') ? shadowOpt : 'open' };
        shadowRoot = this.attachShadow(shadowInit);
      }

      this[PROPS_CONTROLLER] = new PropsController(this, propsConfig, props, shadowRoot);
    }

    override connectedCallback() {
      if ((this as any).__html_props_phantom) return;

      // 1. Apply deferred DOM props (style, dataset, inline events, rest props) on first connection
      this[PROPS_CONTROLLER].applyInitialProps(this);

      // 2. Apply Light DOM content so slots see it (for Lit/FAST wrappers)
      this[PROPS_CONTROLLER].applyLightDomContent(this);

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

    requestUpdate() {
      // If parent has requestUpdate (e.g., Lit), delegate to it and skip our logic
      // @ts-ignore
      if (super.requestUpdate) {
        // @ts-ignore
        super.requestUpdate();
        return;
      }
      // Controller may not exist yet during parent constructor execution
      this[PROPS_CONTROLLER]?.requestUpdate();
    }

    defaultUpdate() {
      // @ts-ignore
      if (super.defaultUpdate) super.defaultUpdate();
      this[PROPS_CONTROLLER]?.defaultUpdate();
    }

    forceUpdate() {
      // @ts-ignore
      if (super.forceUpdate) super.forceUpdate();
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
