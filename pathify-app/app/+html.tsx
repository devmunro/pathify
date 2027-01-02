import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function RootHtml({ children }: PropsWithChildren) {
  return (
    <html lang="en-GB">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#173D30" />
        <meta
          name="description"
          content="Plan the Pennine Way with Pathify. Explore 16 stages, the Bowes Loop, route details and personal trail progress."
        />
        <link rel="manifest" href="/pathify.webmanifest" />
        <title>Pathify | Pennine Way Trail Planner</title>
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
