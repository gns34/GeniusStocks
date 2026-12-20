import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CandleBar } from '../../../types';

@Component({
  selector: 'app-analytics-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>Gann Pivots &amp; Range Analysis — {{ symbol() }}</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <div class="risk-summary">
            <div><span>Last Close ({{ metrics().date }}):</span><b>{{ metrics().close.toFixed(2) }}</b></div>
            <div><span>Pivot Point (PP):</span><b>{{ metrics().pp.toFixed(2) }}</b></div>
            <div>
              <span>Resistance R1 / R2:</span>
              <b style="color: #26A69A">{{ metrics().r1.toFixed(2) }} / {{ metrics().r2.toFixed(2) }}</b>
            </div>
            <div>
              <span>Support S1 / S2:</span>
              <b style="color: #EF5350">{{ metrics().s1.toFixed(2) }} / {{ metrics().s2.toFixed(2) }}</b>
            </div>
            <div><span>Gann Square +45°:</span><b>{{ metrics().gannUp.toFixed(2) }}</b></div>
            <div><span>Gann Square -45°:</span><b>{{ metrics().gannDn.toFixed(2) }}</b></div>
          </div>
        </div>
        <div class="ks-modal-footer">
          <button class="ks-btn primary" (click)="closeModal.emit()">Done</button>
        </div>
      </div>
    </div>
  `,
})
export class AnalyticsModalComponent {
  readonly symbol = input.required<string>();
  readonly bars = input.required<CandleBar[]>();
  readonly closeModal = output<void>();

  readonly metrics = computed(() => {
    const arr = this.bars();
    const last = arr[arr.length - 1];
    const pp = (last.high + last.low + last.close) / 3;
    const r1 = 2 * pp - last.low;
    const s1 = 2 * pp - last.high;
    const r2 = pp + (last.high - last.low);
    const s2 = pp - (last.high - last.low);
    const gannUp = Math.pow(Math.sqrt(last.close) + 0.125, 2);
    const gannDn = Math.pow(Math.sqrt(last.close) - 0.125, 2);
    return {
      date: last.date,
      close: last.close,
      pp,
      r1,
      r2,
      s1,
      s2,
      gannUp,
      gannDn,
    };
  });
}
