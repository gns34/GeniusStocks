import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { IndianMarketApiStatus } from '../../../types';
import { evaluateIndianMarketStatus, getIstParts } from '../../../utils/indianMarketTime';
import { MarketApiService } from '../../services/market-api.service';

@Component({
  selector: 'app-market-clock',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: inline-flex;
      margin-left: auto;
      flex-shrink: 0;
    }
  `,
  template: `
    <div
      #wrapEl
      class="ks-market-clock-wrap"
      (click)="$event.stopPropagation()"
    >
      <button
        type="button"
        class="ks-market-live-btn"
        [class.is-live]="status().isOpen"
        [class.is-closed]="!status().isOpen"
        (click)="togglePopover()"
        [title]="status().reason + ' • ' + ist().dateLabel + ' ' + ist().timeStr + ' IST'"
        [attr.aria-label]="'India Market Status: ' + status().reason + '. Time: ' + ist().timeStr + ' IST'"
        [attr.aria-expanded]="popoverOpen()"
      >
        <span class="ks-live-dot" aria-hidden="true"></span>
        <span class="ks-live-label">{{ status().badgeText }}</span>
      </button>

      <span
        class="ks-ist-clock"
        [title]="'India Stock Market Time (IST): ' + ist().dateLabel"
      >
        {{ ist().timeStr }} <span class="ks-ist-tz">IST</span>
      </span>

      @if (popoverOpen()) {
        <div
          class="ks-market-popover"
          role="dialog"
          aria-label="India Stock Market Status"
        >
          <div class="ks-market-popover-head">
            <span
              class="ks-market-live-btn"
              [class.is-live]="status().isOpen"
              [class.is-closed]="!status().isOpen"
            >
              <span class="ks-live-dot" aria-hidden="true"></span>
              <span class="ks-live-label">{{ status().badgeText }}</span>
            </span>
            <span class="ks-market-source">{{ status().sourceLabel }}</span>
          </div>

          <div class="ks-market-popover-time">
            <div>{{ ist().timeStr }} IST</div>
            <div class="ks-sym-sub">{{ ist().dateLabel }}</div>
          </div>

          <div class="ks-kv-list">
            <div>
              <span>Status</span>
              <b>{{ status().reason }}</b>
            </div>
            <div>
              <span>NSE / BSE Hours</span>
              <b>09:15 – 15:30 IST (Mon–Fri)</b>
            </div>
            @if (status().nextHoliday; as nextHoliday) {
              <div>
                <span>{{ status().holidayName ? 'Today Holiday' : 'Next Holiday' }}</span>
                <b>{{ nextHoliday.date }} ({{ nextHoliday.name }})</b>
              </div>
            }
          </div>

          <button
            type="button"
            class="ks-btn small ks-market-refresh-btn"
            [disabled]="refreshing()"
            (click)="loadMarketStatus(true)"
          >
            {{ refreshing() ? 'Refreshing...' : 'Refresh NSE Status' }}
          </button>
        </div>
      }
    </div>
  `,
})
export class MarketClockComponent {
  private readonly api = inject(MarketApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly wrapEl = viewChild<ElementRef<HTMLDivElement>>('wrapEl');

  readonly now = signal<Date>(new Date());
  readonly liveApi = signal<IndianMarketApiStatus | null>(null);
  readonly popoverOpen = signal<boolean>(false);
  readonly refreshing = signal<boolean>(false);

  readonly ist = computed(() => getIstParts(this.now()));
  readonly status = computed(() =>
    evaluateIndianMarketStatus(this.now(), this.ist(), this.liveApi())
  );

  constructor() {
    const tick = () => this.now.set(new Date());
    const tickId = window.setInterval(tick, 1000);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const controller = new AbortController();
    this.loadMarketStatus(false, controller.signal);

    const pollId = window.setInterval(() => {
      const ist = getIstParts(new Date());
      const nearMarketWindow =
        !ist.isWeekend &&
        ist.secondsSinceMidnight >= 8 * 3600 + 55 * 60 &&
        ist.secondsSinceMidnight <= 15 * 3600 + 40 * 60;
      if (nearMarketWindow) {
        this.loadMarketStatus(false);
      }
    }, 60_000);

    const slowPollId = window.setInterval(() => {
      this.loadMarketStatus(false);
    }, 5 * 60_000);

    this.destroyRef.onDestroy(() => {
      window.clearInterval(tickId);
      document.removeEventListener('visibilitychange', onVisibility);
      controller.abort();
      window.clearInterval(pollId);
      window.clearInterval(slowPollId);
    });

    effect((onCleanup) => {
      if (!this.popoverOpen()) return;
      const onDocClick = (e: MouseEvent) => {
        const el = this.wrapEl()?.nativeElement;
        if (el && !el.contains(e.target as Node)) {
          this.popoverOpen.set(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') this.popoverOpen.set(false);
      };
      document.addEventListener('mousedown', onDocClick);
      window.addEventListener('keydown', onKeyDown);
      onCleanup(() => {
        document.removeEventListener('mousedown', onDocClick);
        window.removeEventListener('keydown', onKeyDown);
      });
    });
  }

  togglePopover(): void {
    this.popoverOpen.update((v) => !v);
  }

  async loadMarketStatus(forceRefresh = false, signalArg?: AbortSignal): Promise<void> {
    try {
      if (forceRefresh) this.refreshing.set(true);
      const data = await this.api.fetchIndianMarketStatus({
        refresh: forceRefresh,
        signal: signalArg,
      });
      this.liveApi.set(data);
    } catch {
      // Fall back to deterministic IST schedule + built-in NSE holiday calendar
    } finally {
      if (forceRefresh) this.refreshing.set(false);
    }
  }
}
