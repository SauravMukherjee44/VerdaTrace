"use client";

import { useEffect } from "react";

const routes: Record<string, string> = {
  "#case-intelligence": "/demo/case-intelligence",
  "#spatial-intelligence": "/demo/spatial-evidence",
  "#workflow-orchestrator": "/demo/workflows",
};

export function DemoSectionLinks() {
  useEffect(() => {
    const redirect = () => {
      const route = routes[window.location.hash];
      if (route) window.location.replace(route);
    };
    redirect();
    window.addEventListener("hashchange", redirect);
    return () => window.removeEventListener("hashchange", redirect);
  }, []);
  return null;
}
