/**
 * Sliding-window limiter kept in memory per process.
 * With several backend instances, move this (and socket.io itself, via the
 * Redis adapter) to Redis so limits and broadcasts are shared.
 */
export class ChatRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns false if the key is over the limit. */
  tryConsume(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  reset(key: string): void {
    this.hits.delete(key);
  }
}
