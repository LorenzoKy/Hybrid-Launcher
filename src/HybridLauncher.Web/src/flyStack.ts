// The open flyouts (components/Flyout.tsx), newest last. Esc and the controller's Back close the newest one first
// (bridge.closeTopLayer). Its own module so the bridge does not import the component.

export type FlyEntry = { close: () => void; el: () => HTMLElement | null };

export const flyStack: FlyEntry[] = [];

/** Closes the newest open flyout; false when none is open. */
export function closeTopFlyout(): boolean {
  const top = flyStack[flyStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** True when a flyout is open (the controller works inside it). */
export function flyoutOpen(): boolean {
  return flyStack.length > 0;
}
