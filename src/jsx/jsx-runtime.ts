type Constructor<T> = new (...args: any[]) => T;

const INTRINSIC_PROPS: symbol = Symbol.for('html-props:intrinsic');
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

const SVG_TAGS = new Set([
  'svg',
  'animate',
  'animateMotion',
  'animateTransform',
  'circle',
  'clipPath',
  'defs',
  'desc',
  'ellipse',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feComposite',
  'feConvolveMatrix',
  'feDiffuseLighting',
  'feDisplacementMap',
  'feDistantLight',
  'feDropShadow',
  'feFlood',
  'feFuncA',
  'feFuncB',
  'feFuncG',
  'feFuncR',
  'feGaussianBlur',
  'feImage',
  'feMerge',
  'feMergeNode',
  'feMorphology',
  'feOffset',
  'fePointLight',
  'feSpecularLighting',
  'feSpotLight',
  'feTile',
  'feTurbulence',
  'filter',
  'foreignObject',
  'g',
  'image',
  'line',
  'linearGradient',
  'marker',
  'mask',
  'metadata',
  'mpath',
  'path',
  'pattern',
  'polygon',
  'polyline',
  'radialGradient',
  'rect',
  'set',
  'stop',
  'switch',
  'symbol',
  'text',
  'textPath',
  'tspan',
  'use',
  'view',
]);

interface IntrinsicTrackedProp {
  existed: boolean;
  initialValue: unknown;
  value: unknown;
}

interface IntrinsicElementMeta {
  props: Map<string, IntrinsicTrackedProp>;
  inlineEvents: Map<string, unknown>;
  customListeners: Map<string, EventListener>;
  ref: JSXRef<any> | null;
  postChildrenProps?: Map<string, unknown>;
}

export type JSXKey = string | number;

export type JSXRef<T = HTMLElement> =
  | ((el: T | null) => void)
  | { current: T | null };

export type JSXStyle =
  | (Partial<CSSStyleDeclaration> & Record<`--${string}`, string | undefined>)
  | string;

export type IntrinsicElementProps<T extends HTMLElement = HTMLElement> =
  & Partial<Omit<T, 'style' | 'children' | 'dataset' | 'list' | 'form'>>
  & {
    key?: JSXKey;
    class?: string;
    className?: string;
    for?: string;
    form?: string;
    list?: string;
    role?: string;
    style?: JSXStyle;
    dataset?: Record<string, string | undefined>;
    ref?: JSXRef<T>;
    children?: any;
    content?: any;
    innerHTML?: string;
    textContent?: string;
    [attr: `data-${string}`]: string | number | boolean | undefined;
    [attr: `aria-${string}`]: string | number | boolean | undefined;
  };

export type IntrinsicSVGElementProps<T extends SVGElement = SVGElement> =
  & Partial<GlobalEventHandlers>
  & {
    key?: JSXKey;
    id?: string;
    class?: string;
    className?: string;
    role?: string;
    tabIndex?: number;
    style?: JSXStyle;
    dataset?: Record<string, string | undefined>;
    ref?: JSXRef<T>;
    children?: any;
    content?: any;
    innerHTML?: string;
    textContent?: string;
    [attr: `data-${string}`]: string | number | boolean | undefined;
    [attr: `aria-${string}`]: string | number | boolean | undefined;
    [attr: string]: any;
  };

const ATTRIBUTE_ONLY_PROPS = new Set(['class', 'for', 'form', 'list', 'role']);

function mergeKeyIntoDataset(
  dataset: Record<string, string | undefined> | undefined,
  key: JSXKey | null | undefined,
): Record<string, string | undefined> | undefined {
  if (key === undefined || key === null) {
    return dataset;
  }
  const existingDataset = dataset && typeof dataset === 'object' ? dataset : undefined;
  return {
    ...existingDataset,
    key: existingDataset?.key ?? String(key),
  };
}

function normalizeChildren(content: unknown): Node[] {
  const items = Array.isArray(content) ? content.flat(Infinity) : [content];
  const nodes: Node[] = [];
  for (const item of items) {
    if (
      item === null || item === undefined || item === true || item === false
    ) {
      continue;
    }
    if (item instanceof Node) {
      nodes.push(item);
    } else if (typeof item === 'string' || typeof item === 'number' || typeof item === 'bigint') {
      nodes.push(document.createTextNode(String(item)));
    }
  }
  return nodes;
}

function applyIntrinsicStyle(el: Element, style: unknown): void {
  if (typeof style === 'string') {
    el.setAttribute('style', style);
  } else if (style && typeof style === 'object' && 'style' in el) {
    const cssStyle = (el as HTMLElement | SVGElement).style;
    for (const [prop, val] of Object.entries(style as Record<string, unknown>)) {
      if (val === undefined || val === null) continue;
      if (prop.startsWith('--')) {
        cssStyle.setProperty(prop, String(val));
      } else {
        (cssStyle as unknown as Record<string, unknown>)[prop] = val;
      }
    }
  }
}

function applyIntrinsicRef(el: Element, ref: unknown): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(el);
  } else if (typeof ref === 'object' && 'current' in ref) {
    (ref as { current: Element | null }).current = el;
  }
}

function createIntrinsicElement(
  tagName: string,
  props: Record<string, any>,
  key?: JSXKey,
): HTMLElement | SVGElement {
  const isSvg = SVG_TAGS.has(tagName);
  const el = (
    isSvg ? document.createElementNS(SVG_NS, tagName) : document.createElement(tagName)
  ) as HTMLElement | SVGElement;

  const {
    children,
    content,
    key: propKey,
    style,
    dataset,
    ref,
    innerHTML,
    textContent,
    ...rest
  } = props;

  const resolvedKey = key !== undefined ? key : propKey;
  const mergedDataset = mergeKeyIntoDataset(dataset, resolvedKey);

  if (style !== undefined) {
    applyIntrinsicStyle(el, style);
  }

  if (mergedDataset && 'dataset' in el) {
    for (const [dataKey, dataVal] of Object.entries(mergedDataset)) {
      if (dataVal !== undefined) {
        el.dataset[dataKey] = String(dataVal);
      }
    }
  }

  const trackedProps = new Map<string, IntrinsicTrackedProp>();
  const inlineEvents = new Map<string, unknown>();
  const customListeners = new Map<string, EventListener>();
  const postChildrenProps = new Map<string, unknown>();
  const isSelect = !isSvg && tagName === 'select';
  const isTextarea = !isSvg && tagName === 'textarea';
  const elRecord = el as unknown as Record<string, unknown>;

  for (const [propName, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;

    // Event handlers: onclick, onClick, or custom on* event listeners
    if (propName.startsWith('on') && propName.length > 2 && typeof value === 'function') {
      if (propName in el) {
        elRecord[propName] = value;
        inlineEvents.set(propName, value);
      } else {
        const lower = propName.toLowerCase();
        if (lower in el) {
          elRecord[lower] = value;
          inlineEvents.set(lower, value);
        } else {
          const eventType = propName.slice(2).toLowerCase();
          el.addEventListener(eventType, value as EventListener);
          customListeners.set(eventType, value as EventListener);
        }
      }
      continue;
    }

    // SVG elements use attributes (className -> class, xlink:* -> XLink namespace)
    if (isSvg) {
      if (propName === 'className' || propName === 'class') {
        el.setAttribute('class', String(value));
      } else if (propName.startsWith('xlink:')) {
        el.setAttributeNS(XLINK_NS, propName, String(value));
      } else if (propName === 'tabIndex' && 'tabIndex' in el) {
        const initialValue = elRecord[propName];
        elRecord[propName] = value;
        trackedProps.set(propName, { existed: true, initialValue, value });
      } else if (typeof value === 'boolean' && !propName.includes('-')) {
        if (value) {
          el.setAttribute(propName, '');
        }
      } else {
        el.setAttribute(propName, String(value));
      }
      continue;
    }

    // Attributes with hyphens (data-*, aria-*) or attribute-only names (class, for, form, list, role)
    if (ATTRIBUTE_ONLY_PROPS.has(propName) || propName.includes('-')) {
      el.setAttribute(propName, String(value));
      continue;
    }

    // Defer <select value|selectedIndex> and <textarea value> until after children are appended
    if (
      (isSelect && (propName === 'value' || propName === 'selectedIndex')) ||
      (isTextarea && propName === 'value')
    ) {
      const initialValue = elRecord[propName];
      postChildrenProps.set(propName, value);
      trackedProps.set(propName, { existed: true, initialValue, value });
      continue;
    }

    if (propName in el) {
      const initialValue = elRecord[propName];
      try {
        elRecord[propName] = value;
        trackedProps.set(propName, { existed: true, initialValue, value });
      } catch {
        el.setAttribute(propName, String(value));
      }
    } else if (typeof value === 'boolean') {
      if (value) {
        el.setAttribute(propName, '');
      }
    } else {
      el.setAttribute(propName, String(value));
    }
  }

  if (innerHTML !== undefined) {
    el.innerHTML = String(innerHTML);
  } else if (textContent !== undefined) {
    el.textContent = String(textContent);
  } else {
    const nodeContent = content !== undefined ? content : children;
    if (nodeContent !== undefined) {
      const nodes = normalizeChildren(nodeContent);
      if (nodes.length > 0) {
        el.append(...nodes);
      }
    }
  }

  for (const [propName, value] of postChildrenProps) {
    elRecord[propName] = propName === 'value' ? String(value) : value;
  }

  const meta: IntrinsicElementMeta = {
    props: trackedProps,
    inlineEvents,
    customListeners,
    ref: ref ?? null,
    postChildrenProps: postChildrenProps.size > 0 ? postChildrenProps : undefined,
  };
  (el as unknown as Record<symbol, IntrinsicElementMeta>)[INTRINSIC_PROPS] = meta;

  applyIntrinsicRef(el, ref);

  return el;
}

/**
 * Fragment component that renders its children directly.
 */
export function Fragment(props: { children?: any; content?: any }): any {
  return props.content ?? props.children;
}

/**
 * Creates an HTML element, SVG element, or a custom element (Automatic Runtime).
 *
 * @param {Constructor<HTMLElement> | string | typeof Fragment} type - The type of element to create.
 * @param {Object} props - The properties to set on the element.
 * @param {JSXKey} [key] - The reconciliation key forwarded to `dataset.key`.
 * @returns {HTMLElement | SVGElement | string | any[]} The created element.
 */
export function jsx(
  type: Constructor<HTMLElement> | string | typeof Fragment,
  props: Record<string, any> = {},
  key?: JSXKey,
): HTMLElement | SVGElement | string | any[] {
  const safeProps = props ?? {};

  if (typeof type === 'function') {
    // Handle Fragment
    if (type === Fragment) {
      return Fragment(safeProps);
    }

    const { children, key: propKey, ...rest } = safeProps;
    const componentProps: Record<string, any> = { ...rest };

    if (children !== undefined && componentProps.content === undefined) {
      // Flatten children to support Fragments and nested arrays
      componentProps.content = Array.isArray(children) ? children.flat(Infinity) : children;
    }

    const resolvedKey = key !== undefined ? key : propKey;
    const mergedDataset = mergeKeyIntoDataset(componentProps.dataset, resolvedKey);
    if (mergedDataset !== undefined) {
      componentProps.dataset = mergedDataset;
    }

    // We assume it's a constructor for an HTMLElement
    return new (type as Constructor<HTMLElement>)(componentProps);
  }

  if (typeof type === 'string') {
    return createIntrinsicElement(type, safeProps, key);
  }

  return '';
}

export const jsxs: typeof jsx = jsx;

export function jsxDEV(
  type: Constructor<HTMLElement> | string | typeof Fragment,
  props: Record<string, any> = {},
  key?: JSXKey,
  _isStaticChildren?: boolean,
  _source?: unknown,
  _self?: unknown,
): HTMLElement | SVGElement | string | any[] {
  return jsx(type, props, key);
}

type IntrinsicHTMLElements = {
  [K in keyof HTMLElementTagNameMap]: IntrinsicElementProps<HTMLElementTagNameMap[K]>;
};

type SVGOnlyTagName = Exclude<keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>;

type IntrinsicSVGElements = {
  [K in SVGOnlyTagName]: IntrinsicSVGElementProps<SVGElementTagNameMap[K]>;
};

export namespace JSX {
  export type Element = HTMLElement | SVGElement;
  export interface ElementClass {
    render?(): any;
  }
  export interface ElementChildrenAttribute {
    children: {};
  }
  export interface IntrinsicAttributes {
    key?: JSXKey;
  }
  // We don't define ElementAttributesProperty so TS uses the constructor signature for class components

  // For intrinsic elements (lowercase HTML tag names, SVG tag names, and custom elements)
  export type IntrinsicElements =
    & IntrinsicHTMLElements
    & IntrinsicSVGElements
    & {
      [tagName: `${string}-${string}`]: IntrinsicElementProps<HTMLElement> & Record<string, any>;
    };
}
