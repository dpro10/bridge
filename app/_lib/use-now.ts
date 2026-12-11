"use client";

import { useSyncExternalStore } from "react";

// A shared clock. Every component that asks for the same interval shares one timer,
// so a feed of 50 items re-renders only the small parts that show a time.
type Clock = {
  subscribe: (onChange: () => void) => () => void;
  get: () => number;
};

function makeClock(intervalMs: number): Clock {
  let now = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(onChange) {
      listeners.add(onChange);
      if (!timer) {
        now = Date.now();
        timer = setInterval(() => {
          now = Date.now();
          listeners.forEach((l) => l());
        }, intervalMs);
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    // Must return the same value until the timer ticks; subscribe() sets the real time
    // before the first paint.
    get() {
      return now;
    },
  };
}

const clocks = {
  250: makeClock(250),
  1000: makeClock(1000),
  5000: makeClock(5000),
} as const;

const serverNow = () => 0;

export function useNow(intervalMs: 250 | 1000 | 5000 = 1000): number {
  const c = clocks[intervalMs];
  return useSyncExternalStore(c.subscribe, c.get, serverNow);
}
