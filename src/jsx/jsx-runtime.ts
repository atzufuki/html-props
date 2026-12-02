type Constructor<T> = new (...args: any[]) => T;

export type JSXKey = string | number;

export type JSXRef<T = HTMLElement> =
  | ((el: T) => void)
  | { current: T | null };

export type JSXStyle =
  | (Partial<CSSStyleDeclaration> & Record<`--${string}`, string>)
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

function applyIntrinsicStyle(el: HTMLElement, style: unknown): void {
  if (typeof style === 'string') {
    el.setAttribute('style', style);
  } else if (style && typeof style === 'object') {
    for (const [prop, val] of Object.entries(style as Record<string, unknown>)) {
      if (val === undefined || val === null) continue;
      if (prop.startsWith('--')) {
        el.style.setProperty(prop, String(val));
      } else {
        (el.style as unknown as Record<string, unknown>)[prop] = val;
      }
    }
  }
}

function applyIntrinsicRef(el: HTMLElement, ref: unknown): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(el);
  } else if (typeof ref === 'object' && 'current' in ref) {
    (ref as { current: HTMLElement | null }).current = el;
  }
}

function createIntrinsicElement(
  tagName: string,
  props: Record<string, any>,
  key?: JSXKey,
): HTMLElement {
  const el = document.createElement(tagName);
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

  if (mergedDataset) {
    for (const [dataKey, dataVal] of Object.entries(mergedDataset)) {
      if (dataVal !== undefined) {
        el.dataset[dataKey] = String(dataVal);
      }
    }
  }

  for (const [propName, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;

    // Event handlers: onclick, onClick, or custom on* event listeners
    if (propName.startsWith('on') && propName.length > 2 && typeof value === 'function') {
      if (propName in el) {
        (el as unknown as Record<string, unknown>)[propName] = value;
      } else {
        const lower = propName.toLowerCase();
        if (lower in el) {
          (el as unknown as Record<string, unknown>)[lower] = value;
        } else {
          el.addEventListener(propName.slice(2).toLowerCase(), value as EventListener);
        }
      }
      continue;
    }

    // Attributes with hyphens (data-*, aria-*) or attribute-only names (class, for, form, list, role)
    if (ATTRIBUTE_ONLY_PROPS.has(propName) || propName.includes('-')) {
      el.setAttribute(propName, String(value));
      continue;
    }

    if (propName in el) {
      try {
        (el as unknown as Record<string, unknown>)[propName] = value;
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
 * Creates an HTML element or a custom element (Automatic Runtime).
 *
 * @param {Constructor<HTMLElement> | string | typeof Fragment} type - The type of element to create.
 * @param {Object} props - The properties to set on the element.
 * @param {JSXKey} [key] - The reconciliation key forwarded to `dataset.key`.
 * @returns {HTMLElement | string | any[]} The created element.
 */
export function jsx(
  type: Constructor<HTMLElement> | string | typeof Fragment,
  props: Record<string, any> = {},
  key?: JSXKey,
): HTMLElement | string | any[] {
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
): HTMLElement | string | any[] {
  return jsx(type, props, key);
}

type IntrinsicHTMLElements = {
  [K in keyof HTMLElementTagNameMap]: IntrinsicElementProps<HTMLElementTagNameMap[K]>;
};

export namespace JSX {
  export type Element = HTMLElement;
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

  // For intrinsic elements (lowercase HTML tag names and custom elements)
  export type IntrinsicElements =
    & IntrinsicHTMLElements
    & {
      [tagName: `${string}-${string}`]: IntrinsicElementProps<HTMLElement> & Record<string, any>;
    };
}
