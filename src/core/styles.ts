import type { Props, StyleState } from './internal.ts';
import type { HTMLElementLike } from './types.ts';

/**
 * Create a fresh style tracking state for an element.
 */
export function createStyleState(): StyleState {
  return {
    appliedKeys: new Set<string>(),
    appliedString: false,
  };
}

/**
 * Apply inline styles (string or style object) to a target element while preserving
 * default styles and clearing stale keys from previous renders.
 */
export function applyStyle(
  target: HTMLElementLike,
  style: Props['style'],
  state: StyleState,
  defaultStyle: Record<string, string | undefined> | string | undefined,
): void {
  if (!target.style) return;

  const trackedKeys = state.appliedKeys;

  // Fast path: nothing applied before and nothing to apply now
  if (style === undefined && defaultStyle === undefined && trackedKeys.size === 0 && !state.appliedString) {
    return;
  }

  // Handle string style - replaces everything
  if (typeof style === 'string') {
    trackedKeys.clear();
    state.appliedString = true;
    if (target.getAttribute('style') !== style) {
      target.setAttribute('style', style);
    }
    return;
  }

  // If previous style was a string and incoming style is not a string, clear old inline style first
  if (state.appliedString) {
    state.appliedString = false;
    target.removeAttribute('style');
  }

  // If incoming style is undefined and default style is a string, apply default string style
  if (style === undefined && typeof defaultStyle === 'string') {
    trackedKeys.clear();
    state.appliedString = true;
    if (target.getAttribute('style') !== defaultStyle) {
      target.setAttribute('style', defaultStyle);
    }
    return;
  }

  // Merge default styles with incoming styles (incoming styles override defaults)
  const mergedStyle: Record<string, string | undefined> = {
    ...(defaultStyle && typeof defaultStyle === 'object' ? defaultStyle : {}),
    ...(style && typeof style === 'object' ? (style as Record<string, string | undefined>) : {}),
  };

  const newKeys = new Set<string>();
  for (const [key, value] of Object.entries(mergedStyle)) {
    if (value !== undefined && value !== null) {
      newKeys.add(key);
    }
  }
  const styleRecord = target.style as unknown as Record<string, string>;

  // Clear style properties that were previously applied but are not in the new merged style
  for (const key of trackedKeys) {
    if (!newKeys.has(key)) {
      if (key.startsWith('--')) {
        if (target.style.getPropertyValue(key) !== '') {
          target.style.removeProperty(key);
        }
      } else if (styleRecord[key] !== '') {
        styleRecord[key] = '';
      }
    }
  }

  // Apply merged style properties only when value changed to avoid redundant style mutations
  for (const key of newKeys) {
    const value = String(mergedStyle[key]);
    if (key.startsWith('--')) {
      if (value === '') {
        if (target.style.getPropertyValue(key) !== '') {
          target.style.removeProperty(key);
        }
      } else if (target.style.getPropertyValue(key) !== value) {
        target.style.setProperty(key, value);
      }
    } else if (styleRecord[key] !== value) {
      styleRecord[key] = value;
    }
  }

  // Update tracked keys
  trackedKeys.clear();
  for (const key of newKeys) {
    trackedKeys.add(key);
  }
}
