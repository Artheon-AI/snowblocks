import { createContext, use } from "react";

/** How the page of a record is open, for its parts. */
type OnPage = {
  /** Another record is open over it, and has the keys. */
  isCovered: boolean;
  isInPeek: boolean;
  /** It stands beside a task, for whoever goes through them. Some keys are for that. */
  isPart: boolean;
};
export const OnPage = createContext<OnPage>({ isCovered: false, isInPeek: false, isPart: false });
export const useOnPage = () => use(OnPage);
