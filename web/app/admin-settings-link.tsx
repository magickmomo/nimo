"use client";

import {useEffect, useState} from "react";

export default function AdminSettingsLink() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let request: AbortController | undefined;
    function check() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void fetch("/api/world/session", {cache:"no-store", signal:controller.signal})
        .then(async response => response.ok && (await response.json()).authenticated === true)
        .then(allowed => { if (!controller.signal.aborted) setVisible(allowed); })
        .catch(() => { if (!controller.signal.aborted) setVisible(false); });
    }
    check();
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      request?.abort();
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);
  return visible ? <a className="site-owner-link" href="/world/settings">Settings</a> : null;
}
