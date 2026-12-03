import { effect, untracked } from '@html-props/signals';
import { handleAttributeChanged, reflectAttributes } from './attributes.ts';
import { PropEventManager } from './events.ts';
import {
  isTemplateResult,
  type ManagedController,
  type ManagedNode,
  normalizeChildren,
  type Props,
  PROPS_CONTROLLER,
  type PropsState,
} from './internal.ts';
import {
  applyAllProps,
  applyCustomProps,
  applyLightDomContentDirect,
  applyRef,
  clearRef,
  createPropsState,
  setupProps,
  updateContent,
} from './props.ts';
import { reconcile } from './reconciler.ts';
import { cancelControllerFlush, type FlushableController, scheduleControllerFlush } from './scheduler.ts';
import type { HTMLElementLike, PropsConfig } from './types.ts';

/**
 * Resolve a method data property along `proto`'s prototype chain without invoking accessors.
 */
function getPrototypeMethod(proto: object | null, name: string): unknown {
  let current: object | null = proto;
  while (current) {
    const desc = Object.getOwnPropertyDescriptor(current, name);
    if (desc) {
      return 'value' in desc ? desc.value : undefined;
    }
    current = Object.getPrototypeOf(current);
  }
  return undefined;
}

/**
 * Internal controller coordinating prop state, events, attributes, rendering,
 * and lifecycle for an `HTMLPropsMixin` element instance.
 *
 * Stored on the host under the `PROPS_CONTROLLER` symbol to avoid property collisions.
 */
export class PropsController implements ManagedController, FlushableController {
  private firstRenderDone = false;
  private lightDomApplied = false;
  private cleanup: (() => void) | null = null;
  private renderDispose: (() => void) | null = null;
  private ref: Props['ref'] | null = null;
  private host: HTMLElementLike;
  private shadowRoot: ShadowRoot | null = null;
  private foreignBaseProto: object | null = null;
  private eventManager: PropEventManager;
  private updateScheduled = false;
  private isRendering = false;
  private connected = false;
  private mountId = 0;

  props: Props = {};
  currentRender: Node | Node[] | null = null;
  propsState: PropsState;
  propsApplied = false;

  constructor(
    host: HTMLElementLike,
    propsConfig: PropsConfig = {},
    props: Props = {},
    shadowRoot: ShadowRoot | null = null,
    foreignBaseProto: object | null = null,
  ) {
    this.host = host;
    this.props = props;
    this.shadowRoot = shadowRoot;
    this.foreignBaseProto = foreignBaseProto;
    this.propsState = createPropsState(propsConfig);
    this.eventManager = new PropEventManager(host);

    setupProps(host, this.propsState, props, this.eventManager);
  }

  getShadowRoot(): ShadowRoot | null {
    return this.shadowRoot;
  }

  setShadowRoot(shadowRoot: ShadowRoot): void {
    this.shadowRoot = shadowRoot;
  }

  getRenderTarget(): HTMLElementLike {
    return (this.shadowRoot ?? this.host.shadowRoot ?? this.host) as unknown as HTMLElementLike;
  }

  applyInitialProps(target: HTMLElementLike = this.host): void {
    if (this.propsApplied) return;
    this.propsApplied = true;
    this.applyProps(target, this.props);
  }

  applyProps(target: HTMLElementLike, props: Props = this.props): void {
    const targetController = (target as unknown as ManagedNode)[PROPS_CONTROLLER] ?? this;
    applyAllProps(target, props, targetController.propsState);
    targetController.propsApplied = true;
  }

  applyRef(target: HTMLElementLike, ref: Props['ref']): void {
    this.ref = applyRef(target, this.ref, ref);
  }

  applyCustomProps(props: Props): boolean {
    return applyCustomProps(props, this.propsState, this.eventManager);
  }

  private getManagedRender(): (() => Node | Node[] | null | undefined) | null {
    const hostRender = (this.host as HTMLElementLike & {
      render?: unknown;
    }).render;
    if (typeof hostRender !== 'function') return null;
    if (
      this.foreignBaseProto &&
      hostRender === getPrototypeMethod(this.foreignBaseProto, 'render')
    ) {
      return null;
    }
    return hostRender as () => Node | Node[] | null | undefined;
  }

  private getManagedUpdate(): (() => void) | null {
    const hostUpdate = (this.host as HTMLElementLike & {
      update?: unknown;
    }).update;
    if (typeof hostUpdate !== 'function') return null;
    if (
      this.foreignBaseProto &&
      hostUpdate === getPrototypeMethod(this.foreignBaseProto, 'update')
    ) {
      return null;
    }
    return hostUpdate as () => void;
  }

  /**
   * Apply content to target element from `render()` or Light DOM props.
   */
  applyContent(target: HTMLElementLike = this.getRenderTarget()): void {
    const renderFn = this.getManagedRender();

    if (renderFn) {
      const renderResult = renderFn.call(this.host);

      // Only use render() result if it returns actual Node(s), not Lit/FAST template results
      if (!isTemplateResult(renderResult)) {
        if (renderResult != null) {
          this.currentRender = renderResult;
          const nodes = normalizeChildren(
            Array.isArray(renderResult) ? renderResult : [renderResult],
          );
          target.replaceChildren(...nodes);
          return;
        } else if (this.currentRender !== null) {
          this.currentRender = [];
          target.replaceChildren();
          return;
        }
      }
    }

    // Props-based content (for wrappers without own render())
    if (this.lightDomApplied) return;
    this.lightDomApplied = true;
    applyLightDomContentDirect(this.host, this.props);
  }

  private applyFullRender(): void {
    const target = this.getRenderTarget();
    this.applyContent(target);
  }

  private performUpdate(): void {
    if (this.firstRenderDone) {
      const updateFn = this.getManagedUpdate();
      if (updateFn) {
        updateFn.call(this.host);
      } else {
        this.reconcileRender();
      }
    } else {
      this.applyFullRender();
      this.firstRenderDone = true;
    }
  }

  private runTracked(fn: () => void): void {
    this.renderDispose?.();
    this.renderDispose = null;

    let isInitialRun = true;
    const dispose = effect(() => {
      if (isInitialRun) {
        isInitialRun = false;
        this.isRendering = true;
        try {
          fn();
        } finally {
          this.isRendering = false;
        }
      } else {
        this.scheduleUpdate();
      }
    });

    if (!this.connected) {
      dispose();
    } else {
      this.renderDispose = dispose;
    }
  }

  private scheduleUpdate(): void {
    if (!this.connected || this.updateScheduled) return;
    this.updateScheduled = true;
    scheduleControllerFlush(this);
  }

  private cancelScheduledUpdate(): void {
    if (!this.updateScheduled) return;
    this.updateScheduled = false;
    cancelControllerFlush(this);
  }

  clearScheduledFlag(): void {
    this.updateScheduled = false;
  }

  flushScheduledUpdate(): void {
    if (!this.updateScheduled) return;
    this.updateScheduled = false;
    if (!this.connected) return;
    this.runTracked(() => this.performUpdate());
  }

  requestUpdate(): void {
    this.scheduleUpdate();
  }

  defaultUpdate(): void {
    if (!this.isRendering && this.connected) {
      this.cancelScheduledUpdate();
      this.runTracked(() => this.reconcileRender());
      return;
    }
    this.reconcileRender();
  }

  private reconcileRender(): void {
    const renderFn = this.getManagedRender();
    if (!renderFn) return;

    const target = this.getRenderTarget();
    const nextRender = renderFn.call(this.host);

    if (isTemplateResult(nextRender)) return;

    if (nextRender == null) {
      // Only clear if render() previously owned rendered children.
      // Preserves Light DOM content for side-effect-only render() components (e.g., layout Column/Row/Container).
      if (this.currentRender !== null) {
        const prevChildren = Array.from(target.childNodes);
        reconcile(prevChildren, [], target);
        this.currentRender = [];
      }
      return;
    }

    const prevChildren = Array.from(target.childNodes);
    const nextChildren = normalizeChildren(
      Array.isArray(nextRender) ? nextRender : [nextRender],
    );

    if (this.currentRender === null && prevChildren.length === 0) {
      target.replaceChildren(...nextChildren);
    } else {
      reconcile(prevChildren, nextChildren, target);
    }
    this.currentRender = Array.from(target.childNodes);
  }

  forceUpdate(): void {
    if (!this.isRendering && this.connected) {
      this.cancelScheduledUpdate();
      this.runTracked(() => {
        this.applyFullRender();
        this.firstRenderDone = true;
      });
      return;
    }
    this.applyFullRender();
  }

  nextMountId(): number {
    return ++this.mountId;
  }

  isCurrentMount(id: number): boolean {
    return this.mountId === id;
  }

  /**
   * Called AFTER super.connectedCallback().
   * Sets up `{ event }` prop listeners and reactive effects.
   */
  onConnected(): void {
    if (this.connected) return;
    this.connected = true;

    this.eventManager.connect(
      this.propsState.propsConfig,
      (key) => {
        const sig = this.propsState.customProps[key];
        return sig ? untracked(sig) : undefined;
      },
    );

    const reflectDispose = effect(() =>
      reflectAttributes(
        this.host,
        this.propsState.propsConfig,
        this.propsState.customProps,
      )
    );

    this.cleanup = () => {
      this.cancelScheduledUpdate();
      clearRef(this.ref, this.host);
      this.ref = null;
      this.renderDispose?.();
      this.renderDispose = null;
      reflectDispose();
      this.eventManager.disconnect();
    };

    this.runTracked(() => this.performUpdate());
  }

  /**
   * Update content dynamically (called by `content` setter).
   */
  updateContent(target: HTMLElementLike): void {
    updateContent(target, this.props.content);
  }

  /**
   * Apply Light DOM content from props once per connection (for wrapper components).
   */
  applyLightDomContent(target: HTMLElementLike): void {
    if (this.lightDomApplied) return;
    this.lightDomApplied = true;
    applyLightDomContentDirect(target, this.props);
  }

  onDisconnected(): void {
    this.connected = false;
    this.lightDomApplied = false; // Reset for reconnection
    this.mountId++;
    if (this.cleanup) {
      this.cleanup();
      this.cleanup = null;
    }
  }

  attributeChangedCallback(
    name: string,
    oldVal: string | null,
    newVal: string | null,
  ): void {
    handleAttributeChanged(
      this.host,
      this.propsState.propsConfig,
      name,
      oldVal,
      newVal,
    );
  }
}
