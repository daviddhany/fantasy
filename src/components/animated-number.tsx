"use client";

import { animate, useReducedMotion } from "motion/react";
import * as React from "react";

/** Subtle count-up for points. Renders the final value immediately when motion is reduced. */
export function AnimatedNumber({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = React.useState(value);
  React.useEffect(() => {
    if (reduce) {
      setShown(value);
      return;
    }
    const c = animate(0, value, { duration: 0.8, ease: "easeOut", onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [value, reduce]);
  return <span>{shown}</span>;
}
