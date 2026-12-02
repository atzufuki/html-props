import { HTML_PROPS_MIXIN, PROPS_CONTROLLER, PropsController } from './controller.ts';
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
      shadow?: boolean | ShadowRootInit;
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
    [PROPS_CONTROLLER]: PropsController;

    static define(tagName: string, options?: any) {
      customElements.define(tagName, this as any, options);
      return this;
    }

    static get observedAttributes() {
      const propsConfig = (this as any).__propsConfig as PropsConfig;
      if (!propsConfig) return [];
      return Object.entries(propsConfig)
        .filter(([_, cfg]) => cfg.attribute)
        .map(([key, cfg]) => {
          if (typeof cfg.attribute === 'string') return cfg.attribute;
          return key.toLowerCase();
        });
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
        if (
          shadowPropConfig && typeof shadowPropConfig === 'object' &&
          ('default' in shadowPropConfig || 'type' in shadowPropConfig || 'attribute' in shadowPropConfig)
        ) {
          defaultShadow = shadowPropConfig.default;
        } else {
          defaultShadow = shadowPropConfig;
        }
      }

      const shadowOpt = props.shadow ?? (this.constructor as any).shadow ?? defaultShadow;
      if (shadowOpt && !this.shadowRoot) {
        const shadowInit = typeof shadowOpt === 'object'
          ? shadowOpt
          : { mode: (shadowOpt === 'closed' || shadowOpt === 'open') ? shadowOpt : 'open' };
        this.attachShadow(shadowInit);
      }

      this[PROPS_CONTROLLER] = new PropsController(this, propsConfig, props);
    }

    override connectedCallback() {
      if ((this as any).__html_props_phantom) return;

      // 1. Apply Light DOM content FIRST so slots see it (for Lit/FAST wrappers)
      this[PROPS_CONTROLLER].applyLightDomContent(this);

      // 2. Call super.connectedCallback (Lit/FAST will initialize and render)
      // @ts-ignore
      if (super.connectedCallback) super.connectedCallback();

      // 3. Apply ref now that element is fully connected
      this[PROPS_CONTROLLER].applyRef(this, this[PROPS_CONTROLLER].props.ref);

      // 4. Set up effects AFTER super (so Lit/FAST is initialized)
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

    get content() {
      return this[PROPS_CONTROLLER]?.props?.content;
    }

    set content(value: any) {
      if (this[PROPS_CONTROLLER]) {
        this[PROPS_CONTROLLER].props.content = value;
        this[PROPS_CONTROLLER].updateContent(this);
      }
    }
  }

  if (config && typeof config === 'object') {
    const parentConfig = (Base as any).__propsConfig || {};
    const mergedConfig: Record<string, any> = { ...parentConfig };

    // Smart merge: if parent has a PropConfig object and child provides a plain value,
    // treat it as overriding just the default, not the entire config
    for (const [key, value] of Object.entries(config)) {
      const parentValue = parentConfig[key];
      const isParentPropConfig = parentValue &&
        typeof parentValue === 'object' && (
          typeof parentValue.type === 'function' ||
          'default' in parentValue ||
          'attribute' in parentValue
        );
      const isChildPropConfig = value && typeof value === 'object' && (
        typeof (value as any).type === 'function' ||
        'default' in (value as any) ||
        'attribute' in (value as any)
      );

      if (isParentPropConfig && !isChildPropConfig) {
        // Child provides a plain value -> override just the default
        mergedConfig[key] = { ...parentValue, default: value };
      } else {
        // Child provides a full PropConfig or parent doesn't have one
        mergedConfig[key] = value;
      }
    }

    (HTMLPropsElement as any).__propsConfig = mergedConfig;
  }

  return HTMLPropsElement as any;
}
