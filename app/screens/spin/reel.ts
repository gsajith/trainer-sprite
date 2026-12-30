export type Settle = "bounce" | "clunk" | "glide";

export type Ride = {
  /** Tiles a second at full speed. The real one differs a little, so that the reel ends on a whole tile. */
  speed: number;
  /** Milliseconds until the last tile is in its place. */
  run: number;
  settle: Settle;
  /** How long the settling takes. A bounce and a clunk come after the run, a glide is its last part. */
  settleTime: number;
  /** How far a bounce or a clunk goes, in percent of a tile. */
  settleSize: number;
};

/** How long a reel takes to reach its speed. */
const RAMP = 220;

const phases = ({ run, settle, settleTime }: Ride) => {
  const ramp = Math.min(RAMP, run / 2);
  return { ramp, brake: settle === "glide" ? Math.min(settleTime, run - ramp) : 0 };
};

/** The run in milliseconds at full speed that would go as far. Speeding up covers half of what full speed does, and the glide a third. */
const effective = (ride: Ride) => {
  const { ramp, brake } = phases(ride);
  return ride.run - ramp / 2 - (brake * 2) / 3;
};

/** How many tiles pass until the one it stops on, which is the last of them. */
export const distance = (ride: Ride) => Math.max(1, Math.round((ride.speed * effective(ride)) / 1000));

/** When the reel stands still. */
export const stillAt = (ride: Ride) => ride.run + (ride.settle === "glide" ? 0 : ride.settleTime);

/** How many tiles have passed, this many milliseconds after the reel's start. */
export function position(time: number, ride: Ride): number {
  const { run, settle, settleTime, settleSize } = ride;
  const end = distance(ride);
  if (time <= 0) return 0;
  if (time >= stillAt(ride)) return end;
  if (time >= run) {
    const at = (time - run) / settleTime;
    const size = settleSize / 100;
    // A bounce runs past its place and comes back. A clunk stops dead and jumps back twice, the second time less.
    return settle === "bounce" ? end + size * Math.sin(Math.PI * at) * (1 - at) : end - size * Math.abs(Math.sin(2 * Math.PI * at)) * (1 - at) ** 2;
  }
  const { ramp, brake } = phases(ride);
  const speed = end / effective(ride);
  if (time < ramp) return (speed * time ** 2) / (2 * ramp);
  if (time < run - brake) return speed * (time - ramp / 2);
  const left = (run - time) / brake;
  return end - ((speed * brake) / 3) * left ** 3;
}
