import { z } from 'zod';
import { APP_MODES, OPEN_IN_CHOICES } from './open-in';

/**
 * What the server takes for Open Ansvisor in. Apart from open-in.ts:
 * the menu and the page's frame use that one, and would bring the validation library with every page.
 */
export const openInChoice = z.enum(OPEN_IN_CHOICES);
export const appMode = z.enum(APP_MODES);
