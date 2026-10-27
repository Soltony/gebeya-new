import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { resolveAsOfDate } from '../domain/as-of-date.js';

/**
 * The business date of loan calculations: the configured ASOF_DATE (testing
 * environments) or today, always at the start of the day. Replaces Gebeya's
 * `getAsOfDate()` / `getServerAsOfDate()`.
 */
@Injectable()
export class BusinessClock {
  private readonly override: string | null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.override = config.gebeya.asOfDate;
  }

  /** Start of the effective business day. */
  asOfDate(now: Date = new Date()): Date {
    return resolveAsOfDate(this.override, now);
  }

  /** Whether a simulated date is configured. */
  get simulated(): boolean {
    return this.override !== null;
  }
}
