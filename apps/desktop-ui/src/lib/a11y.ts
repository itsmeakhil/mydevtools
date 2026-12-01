import type { KeyboardEvent, MouseEvent } from "react";

/**
 * Props that make a non-button element behave like one for keyboard users.
 *
 * Prefer a real `<button type="button">`. Reach for this only where that is not
 * available: a clickable row that already contains its own buttons (nesting is
 * invalid), or an element whose tag the layout depends on.
 *
 * An element with `role="button"` that cannot be focused or activated is worse
 * than an unlabelled div — it promises a control that is not there — so the
 * role, the tab stop and the key handling are deliberately issued together and
 * never separately.
 */
export type ActivateOptions = {
  /** Accessible name, when the element's own content does not provide one. */
  label?: string;
  /** Toggle state, for controls that stay on or off. */
  pressed?: boolean;
  /** Keep the activation from also triggering a clickable ancestor. */
  stopPropagation?: boolean;
  disabled?: boolean;
};

export type ActivateEvent = MouseEvent | KeyboardEvent;

export type ActivateProps = {
  role: "button";
  tabIndex: number;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  "aria-disabled"?: boolean;
  onClick: (event: MouseEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

/**
 * `onActivate` receives the originating event. Some rows have to ignore a
 * click that landed on a control inside them, which is only knowable from the
 * event — and doing that here, rather than re-declaring `onClick` after the
 * spread, keeps the element's role visible to the linter.
 */
export function activateProps(
  onActivate: (event: ActivateEvent) => void,
  opts: ActivateOptions = {},
): ActivateProps {
  const { label, pressed, stopPropagation, disabled } = opts;

  return {
    role: "button",
    // Out of the tab order when disabled, matching a real disabled button.
    tabIndex: disabled ? -1 : 0,
    ...(label === undefined ? {} : { "aria-label": label }),
    ...(pressed === undefined ? {} : { "aria-pressed": pressed }),
    ...(disabled ? { "aria-disabled": true } : {}),
    onClick: (event: MouseEvent) => {
      if (disabled) return;
      onActivate(event);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (disabled) return;
      // Space scrolls the page by default, and Enter can submit a form.
      event.preventDefault();
      if (stopPropagation) event.stopPropagation();
      onActivate(event);
    },
  };
}
