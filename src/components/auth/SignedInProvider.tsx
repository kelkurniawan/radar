"use client";

import { createContext, useContext, type ReactNode } from "react";

const SignedInContext = createContext(false);

/** Lets client components skip account-only requests for guests instead of firing a 401. */
export function SignedInProvider({
  signedIn,
  children,
}: {
  signedIn: boolean;
  children: ReactNode;
}) {
  return <SignedInContext.Provider value={signedIn}>{children}</SignedInContext.Provider>;
}

export function useSignedIn(): boolean {
  return useContext(SignedInContext);
}
