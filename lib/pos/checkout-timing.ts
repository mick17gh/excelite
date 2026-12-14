/**
 * Optional POS checkout step timings.
 * Enable with POS_CHECKOUT_TIMING=1 or NEXT_PUBLIC_POS_CHECKOUT_TIMING=1.
 */

export function isPosCheckoutTimingEnabled(): boolean {
  return (
    process.env.POS_CHECKOUT_TIMING === "1" ||
    process.env.NEXT_PUBLIC_POS_CHECKOUT_TIMING === "1"
  );
}

export type CheckoutTimer = {
  step: (name: string) => void;
  done: () => void;
};

export function createCheckoutTimer(label = "checkout"): CheckoutTimer {
  const enabled = isPosCheckoutTimingEnabled();
  if (!enabled) {
    return { step() {}, done() {} };
  }

  const start = performance.now();
  let last = start;
  const steps: { name: string; ms: number; sinceStart: number }[] = [];

  return {
    step(name: string) {
      const now = performance.now();
      steps.push({
        name,
        ms: Math.round((now - last) * 10) / 10,
        sinceStart: Math.round((now - start) * 10) / 10,
      });
      last = now;
    },
    done() {
      const total = Math.round((performance.now() - start) * 10) / 10;
      const detail = steps
        .map((s) => `${s.name}=${s.ms}ms (+${s.sinceStart}ms)`)
        .join(", ");
      console.log(`[POS checkout timing] ${label} total=${total}ms ${detail}`);
    },
  };
}
