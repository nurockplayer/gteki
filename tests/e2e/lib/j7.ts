export type J7Sample = {
  index: number;
  mode: string;
  arrival: boolean;
  camera: { lock: number };
  ride?: { farEndY: number; leftM: number; cat: { x: number; y0: number; y1: number } | null } | null;
  axisDeg: number | null;
};

export function summariseJ7(samples: J7Sample[]) {
  const escalators = samples.filter((sample) => !sample.arrival && sample.mode === "escalator");
  const rides = samples.filter((sample) => sample.camera.lock >= 0.99 && sample.ride && sample.ride.leftM >= 6);
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
    return sorted.length ? (sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2) : null;
  };
  const locks = escalators.map((sample) => sample.camera.lock);
  const axes = escalators.map((sample) => sample.axisDeg as number);
  let rideCount = 0, inRide = false;
  for (const sample of samples) {
    const riding = sample.camera.lock >= 0.99 && !!sample.ride && sample.ride.leftM >= 6;
    if (riding && !inRide) rideCount++;
    inRide = riding;
  }
  const cats = rides.filter((sample) => sample.ride?.cat);
  const axisDegMax = axes.length ? Math.max(...axes) : null;
  return {
    status: !escalators.some((sample) => (sample.axisDeg as number) > 12) ? "pass" as const : "fail" as const,
    rideCount,
    farEndY: median(rides.map((sample) => sample.ride!.farEndY)),
    catHeight: median(cats.map((sample) => sample.ride!.cat!.y1 - sample.ride!.cat!.y0)),
    feetY: median(cats.map((sample) => sample.ride!.cat!.y1)),
    catX: median(cats.map((sample) => sample.ride!.cat!.x)),
    count: escalators.length,
    lockMin: locks.length ? Math.min(...locks) : null,
    lockMedian: median(locks),
    axisDegMax,
    axisDegMedian: median(axes),
    lockBelow099: escalators.filter((sample) => sample.camera.lock < 0.99).map((sample) => sample.index),
  };
}
