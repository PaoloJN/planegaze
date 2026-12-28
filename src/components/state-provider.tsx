"use client";

import { ReactNode } from "react";
import { Provider as JotaiProvider } from "jotai";
import jotaiStore from "@/state/store";

export default function StateProvider({ children }: { children: ReactNode }) {
  return <JotaiProvider store={jotaiStore}>{children}</JotaiProvider>;
}
