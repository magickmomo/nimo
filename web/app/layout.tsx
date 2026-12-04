import type { Metadata } from "next";
import "./style.css";
import AdminSettingsLink from "./admin-settings-link";

export const metadata: Metadata = {
  title: "Nimo’s World",
  description: "Explore Nimo’s autonomous world.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <a className="brand" href="/" aria-label="Nimo home">nimo.</a>
          <AdminSettingsLink />
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
