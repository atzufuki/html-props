// Minimal interface for DOM elements to avoid type errors if lib.dom is missing
export interface HTMLElementLike {
  connectedCallback?(): void;
  disconnectedCallback?(): void;
  attributeChangedCallback?(
    name: string,
    oldVal: string | null,
    newVal: string | null,
  ): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  dispatchEvent(event: Event): boolean;
  addEventListener(
    type: string,
    listener: EventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListener,
    options?: boolean | EventListenerOptions,
  ): void;
  replaceChildren(...nodes: (Node | string)[]): void;
  style: CSSStyleDeclaration;
  dataset: DOMStringMap;
  textContent: string | null;
  shadowRoot: ShadowRoot | null;
  attachShadow(init: ShadowRootInit): ShadowRoot;
  childNodes: NodeListOf<ChildNode>;
  firstChild: ChildNode | null;
  insertBefore<T extends Node>(node: T, child: Node | null): T;
  hasChildNodes(): boolean;
  readonly nodeType: number;
  readonly localName: string;
  readonly id: string;
  readonly isConnected?: boolean;
  readonly attributes: NamedNodeMap;
  querySelectorAll(selectors: string): NodeListOf<Element>;
  readonly parentNode: ParentNode | null;
  remove(): void;
  readonly nextSibling: ChildNode | null;
  isEqualNode(otherNode: Node | null): boolean;
  nodeValue: string | null;
  innerHTML: string;
}

export type Constructor<T = HTMLElementLike> = new (...args: any[]) => T;

export type PropType =
  | StringConstructor
  | NumberConstructor
  | BooleanConstructor
  | ArrayConstructor
  | ObjectConstructor
  | FunctionConstructor;

export interface PropConfig {
  type?: PropType;
  default?: unknown;
  attribute?: boolean | string;
  event?: string;
}

export type Prop<T> = { default: T } & PropConfig;

// Generic PropsConfig that includes native properties of T for suggestions
export type PropsConfig<T = any> =
  & {
    [K in keyof T]?: NativePropertyType<T, K>;
  }
  & {
    [key: string]: any;
  };

export type InferPropType<T> = T extends string ? StringConstructor
  : T extends number ? NumberConstructor
  : T extends boolean ? BooleanConstructor
  : T extends any[] ? ArrayConstructor
  : T extends Function ? FunctionConstructor
  : ObjectConstructor;

export type ConstructorType<T> = T extends StringConstructor ? string
  : T extends NumberConstructor ? number
  : T extends BooleanConstructor ? boolean
  : T extends ArrayConstructor ? any[]
  : T extends ObjectConstructor ? object
  : T extends FunctionConstructor ? Function
  : any;

// It is a config if it has a PropType constructor, or is a PropConfig-shaped object with default/attribute
type IsPropConfig<T> = T extends { type: PropType } ? true
  : T extends { default: any; attribute?: boolean | string; event?: string; type?: PropType }
    ? (keyof T extends keyof PropConfig ? true : false)
  : T extends { attribute: boolean | string } ? (keyof T extends keyof PropConfig ? true : false)
  : false;

type HasDefault<T> = T extends { default: any } ? true : false;

// Helper to infer type from PropConfig, respecting specific type of default value if present
type GetPropType<P> = P extends { type: infer T }
  ? (P extends { default: infer D } ? (unknown extends D ? ConstructorType<T>
      : (D extends null ? ConstructorType<T> | null : D))
    : ConstructorType<T>)
  : P extends { default: infer D } ? D
  : any;

// If T is PropConfig, use GetPropType<T>. Else use T (direct value type).
export type InferProps<C extends PropsConfig> = {
  [K in keyof C]: IsPropConfig<C[K]> extends true ? GetPropType<C[K]>
    : C[K];
};

type RawInferConstructorProps<C extends PropsConfig> =
  & {
    // Required: PropConfig without default
    [
      K in keyof C as IsPropConfig<C[K]> extends true ? (HasDefault<C[K]> extends true ? never : K)
        : never
    ]: GetPropType<C[K]>;
  }
  & {
    // Optional: PropConfig with default OR Direct Value
    [
      K in keyof C as IsPropConfig<C[K]> extends true ? (HasDefault<C[K]> extends true ? K : never)
        : K
    ]?: IsPropConfig<C[K]> extends true ? GetPropType<C[K]> : C[K];
  };

export type InferConstructorProps<C extends PropsConfig> = Omit<
  RawInferConstructorProps<C>,
  'style'
>;

export interface TypedPropConfig<T> extends Omit<PropConfig, 'type' | 'default'> {
  type: InferPropType<T>;
  default?: T;
}

export interface HTMLPropsInterface {
  render(): Node | Node[] | null;
}

/**
 * Inline style object supporting standard CSS properties and CSS custom properties (`--*`).
 */
export type CSSStyleObject = Partial<CSSStyleDeclaration> & {
  [key: `--${string}`]: string | undefined;
};

/**
 * Accepted value for the `style` prop: a style object (including CSS custom properties)
 * or a raw inline CSS string.
 */
export type StyleProp = CSSStyleObject | string;

// Helper to get the expected type for a native property
// We allow StyleProp (including CSS custom properties) for style
export type NativePropertyType<T, K extends keyof T> = K extends 'style' ? StyleProp
  : T[K];

// Validator type to enforce:
// 1. Native properties must match their native type (no PropConfig allowed)
// 2. Custom properties must be valid PropConfig
export type PropsConfigValidator<T, C> = {
  [K in keyof C]: K extends keyof T ? NativePropertyType<T, K>
    : PropConfig;
};

export type HTMLProps<T> = Omit<Partial<T>, 'style'> & {
  style?: StyleProp;
} & {
  [key: string]: any;
};
