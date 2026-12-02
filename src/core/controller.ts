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
import type { HTMLElementLike, PropsConfig } from './types.ts';

/**
 * Internal controller coordinating prop state, events, attributes, rendering,
 * and lifecycle for an `HTMLPropsMixin` element instance.
 *
 * Stored on the host under the `PROPS_CONTROLLER` symbol to avoid property collisions.
 */
export class PropsController implements ManagedController {
  private firstRenderDone = false;
  private lightDomApplied = false;
  private cleanup: (() => void) | null = null;
  private ref: Props['ref'] | null = null;
  private host: HTMLElementLike;
  private eventManager: PropEventManager;
  private updateScheduled = false;
  private connected = false;
  private mountId = 0;

  props: Props = {};
  currentRender: Node | Node[] | null = null;
  propsState: PropsState;

  constructor(
    host: HTMLElementLike,
    propsConfig: PropsConfig = {},
    props: Props = {},
  ) {
    this.host = host;
    this.props = props;
    this.propsState = createPropsState(propsConfig);
    this.eventManager = new PropEventManager(host);

    setupProps(host, this.propsState, props, this.eventManager);
    this.applyProps(host, props);
  }

  applyProps(target: HTMLElementLike, props: Props = this.props): void {
    const targetController = (target as unknown as ManagedNode)[PROPS_CONTROLLER] ?? this;
    applyAllProps(target, props, targetController.propsState);
  }

  applyRef(target: HTMLElementLike, ref: Props['ref']): void {
    this.ref = applyRef(target, this.ref, ref);
  }

  applyCustomProps(props: Props): boolean {
    return applyCustomProps(props, this.propsState, this.eventManager);
  }

  /**
   * Apply content to target element from `render()` or Light DOM props.
   */
  applyContent(target: HTMLElementLike = this.host): void {
    const hostWithRender = this.host as HTMLElementLike & {
      render?(): Node | Node[] | null | undefined;
    };

    if (hostWithRender.render) {
      const renderResult = hostWithRender.render();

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
    applyLightDomContentDirect(target, this.props);
  }

  requestUpdate(): void {
    if (this.updateScheduled) return;
    this.updateScheduled = true;

    try {
      const hostWithMethods = this.host as HTMLElementLike & {
        update?(): void;
        render?(): Node | Node[] | null;
      };

      if (this.firstRenderDone) {
        if (hostWithMethods.update) {
          hostWithMethods.update();
        } else {
          this.defaultUpdate();
        }
      } else {
        this.forceUpdate();
        this.firstRenderDone = true;
      }
    } finally {
      this.updateScheduled = false;
    }
  }

  defaultUpdate(): void {
    const hostWithRender = this.host as HTMLElementLike & {
      render?(): Node | Node[] | null | undefined;
    };
    if (!hostWithRender.render) return;

    const target = (this.host.shadowRoot ?? this.host) as HTMLElementLike;
    const nextRender = hostWithRender.render();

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
    const target = (this.host.shadowRoot ?? this.host) as HTMLElementLike;
    this.applyContent(target);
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

    const renderDispose = effect(() => this.requestUpdate());
    const reflectDispose = effect(() =>
      reflectAttributes(
        this.host,
        this.propsState.propsConfig,
        this.propsState.customProps,
      )
    );

    this.cleanup = () => {
      clearRef(this.ref, this.host);
      this.ref = null;
      renderDispose();
      reflectDispose();
      this.eventManager.disconnect();
    };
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
