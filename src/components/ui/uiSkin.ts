import { createContext, useContext } from "react";

/**
 * True under the admin shell: the shared form primitives (Field.tsx) render
 * their richer admin variants there — e.g. <Select> becomes the styled
 * <Dropdown> — while the storefront keeps the native controls (the phone's
 * own picker is the better UX for a shopper choosing a wilaya).
 */
export const RichControlsContext = createContext(false);

export function useRichControls(): boolean {
  return useContext(RichControlsContext);
}
