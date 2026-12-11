// The three events a test meeting can simulate on a Test Payment (test-events.server.ts runs them). Apart from that file so the
// Payments page can list them in the browser.
export const SIMULATIONS = ["refund", "dispute", "reversal"] as const;
export type Simulation = (typeof SIMULATIONS)[number];

export const SIMULATION_LABELS: Record<Simulation, string> = {
  refund: "Simulate Refund",
  dispute: "Simulate Dispute",
  reversal: "Simulate Reversal",
};
