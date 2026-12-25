import { BusinessRuleError } from '../business.error';

/** Value Object bất biến đại diện cho khoảng thời gian nửa mở `[start, end)`. */
export class TimeRange {
  private constructor(
    readonly start: Date,
    readonly end: Date,
  ) {}

  static of(start: Date, end: Date): TimeRange {
    const s = start.getTime();
    const e = end.getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
      throw new BusinessRuleError('TIME_RANGE', 'Khoảng thời gian phải có thời điểm kết thúc sau thời điểm bắt đầu');
    }
    return new TimeRange(new Date(s), new Date(e));
  }

  durationMinutes(): number {
    return Math.round((this.end.getTime() - this.start.getTime()) / 60_000);
  }

  overlaps(other: TimeRange): boolean {
    return this.start < other.end && other.start < this.end;
  }

  contains(point: Date): boolean {
    const t = point.getTime();
    return t >= this.start.getTime() && t < this.end.getTime();
  }

  covers(inner: TimeRange): boolean {
    return this.start.getTime() <= inner.start.getTime() && inner.end.getTime() <= this.end.getTime();
  }
}
