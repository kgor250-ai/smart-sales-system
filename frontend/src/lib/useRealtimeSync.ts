"use client";

import { useEffect } from "react";

export function useRealtimeSync(onSync: () => void) {
  useEffect(() => {
    const handler = () => {
      onSync();
    };
    window.addEventListener("smart-sales:sync", handler);
    return () => {
      window.removeEventListener("smart-sales:sync", handler);
    };
  }, [onSync]);
}
