// ============================================================
// A Kalman filter for GPS positions: each fix is weighed by its own
// stated accuracy against where the last estimate says the walker
// should be, given how fast they could have moved since. Good fixes
// pull hard; poor ones barely nudge. It takes the scribble out of a
// track without cutting its corners.
// ============================================================

export class PositionFilter {
  private lat = 0;
  private lon = 0;
  /** Variance of the estimate, in m². Negative until the first fix. */
  private variance = -1;
  private t = 0;

  /** `speed` is how fast the position is expected to drift, in m/s (the process noise). */
  constructor(private readonly speed = 3) {}

  /** Folds in a fix and returns the estimate. */
  push(lat: number, lon: number, accuracy: number, timestamp: number): [number, number] {
    const acc = Math.max(1, accuracy);
    if (this.variance < 0) {
      this.lat = lat;
      this.lon = lon;
      this.variance = acc * acc;
      this.t = timestamp;
      return [lat, lon];
    }
    const dt = Math.max(0, timestamp - this.t) / 1000;
    this.t = timestamp;
    // Time passing makes the old estimate less certain.
    this.variance += dt * this.speed * this.speed;
    const gain = this.variance / (this.variance + acc * acc);
    this.lat += gain * (lat - this.lat);
    this.lon += gain * (lon - this.lon);
    this.variance *= 1 - gain;
    return [this.lat, this.lon];
  }

  reset(): void {
    this.variance = -1;
  }
}
