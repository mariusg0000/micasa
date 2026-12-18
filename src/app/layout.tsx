/*
WHAT:    Root application layout for every MiCasa route.
WHY:     Global metadata and shared CSS setup belong in a single app shell.
HOW:     Import Tailwind globals and expose base metadata for the dashboard app.
PARAMS:  none
RETURNS: JSX.Element - wrapped page content for the App Router.
*/
import type { Metadata } from "next";
import type { ReactElement, ReactNode } from "react";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: "MiCasa",
  description: "A modern self-hosted homepage and admin-configurable dashboard."
};

type RootLayoutProps = {
  children: ReactNode;
};

/**
 * WHAT:    Wrap all routes with the base HTML document.
 * WHY:     Next.js App Router requires a shared root layout entry point.
 * HOW:     Render the html/body shell and pass the route content through unchanged.
 * PARAMS:  props: RootLayoutProps - child route tree.
 * RETURNS: JSX.Element - root document layout.
 */
export default function RootLayout({ children }: RootLayoutProps): ReactElement {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
