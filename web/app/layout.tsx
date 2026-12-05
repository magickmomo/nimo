import type { Metadata } from "next";
import "./style.css";
import AdminSettingsLink from "./admin-settings-link";

export const metadata: Metadata = {
  title: "Nimo’s Garden",
  description: "Visit Nimo’s Garden, a small world where Nimo explores, grows things, and draws.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <a className="brand" href="/" aria-label="Nimo’s Garden home">nimo.</a>
          <AdminSettingsLink />
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
