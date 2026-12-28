// The Devtools switch on the bar, and `?devtools=1`: the devtools panel from
// `@isoloop/devtools`, a visual isolate in its own worker reading the kernel's
// inspection feed, as on the dashboards
// (apps/dashboards/plant/src/isoloop/devtools.ts). The Isoloop build only:
// src/main.tsx imports this file, the native entries don't. The package is
// imported lazily, so a page without the flag loads none of its code.
import type { Kernel } from '@isoloop/host';
import { devtoolsRequested, mountDevtoolsSwitch } from '../../../../shared/devtools-switch.ts';

/** Puts the switch on the bar, and opens the panel when the URL asks for it. */
export function startDevtools(kernel: Kernel): void {
  mountDevtoolsSwitch(document.querySelector('.ui-bar'));
  if (devtoolsRequested())
    void import('@isoloop/devtools').then(({ connectDevtools }) => connectDevtools(kernel));
}
