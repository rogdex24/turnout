import { createContext } from "react";

/**
 * False inside a story matrix, where an input asked to take focus does not. Four copies of a screen would each take focus, and
 * the keyboard then scrolls the matrix to the last copy. True, the app's normal state, everywhere else.
 */
export const AutoFocusContext = createContext(true);

/**
 * A field that takes focus as its page opens waits this long. Asked for while the page is still being put up, an iPhone drops a keyboard that was
 * already there and slides a new one in, and the words of the page wait for it.
 */
export const FOCUS_MS = 250;
