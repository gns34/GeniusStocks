import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { ChartSettings } from '../../../types';
import { DEFAULT_CHART_SETTINGS } from '../../constants/chart-defaults';

@Component({
  selector: 'app-chart-settings-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>Max Number of Candles &amp; Chart Settings</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <label class="ks-field">
            <span>Set Max Number of Candles in Chart ({{ draft().maxCandles }})</span>
            <input
              type="range"
              min="30"
              max="1300"
              [value]="draft().maxCandles"
              (input)="setMaxCandles($event)"
            />
          </label>
          <label class="ks-field">
            <span>Chart Style</span>
            <select [value]="draft().chartStyle" (change)="setChartStyle($event)">
              <option value="candles">Candlesticks</option>
              <option value="ohlc">OHLC Bars</option>
              <option value="line">Line Chart</option>
            </select>
          </label>
          <label class="ks-checkbox">
            <input
              type="checkbox"
              [checked]="draft().showGrid"
              (change)="setBool('showGrid', $event)"
            />
            <span>Show Gridlines</span>
          </label>
          <label class="ks-checkbox">
            <input
              type="checkbox"
              [checked]="draft().showVolume"
              (change)="setBool('showVolume', $event)"
            />
            <span>Show Volume Histogram (Below Chart)</span>
          </label>
          <label class="ks-checkbox">
            <input
              type="checkbox"
              [checked]="draft().showCrosshair"
              (change)="setBool('showCrosshair', $event)"
            />
            <span>Show Crosshair</span>
          </label>
        </div>
        <div class="ks-modal-footer">
          <button class="ks-btn primary" (click)="submit()">Okay</button>
          <button class="ks-btn" (click)="closeModal.emit()">Cancel</button>
        </div>
      </div>
    </div>
  `,
})
export class ChartSettingsModalComponent {
  readonly settings = input.required<ChartSettings>();
  readonly applySettings = output<ChartSettings>();
  readonly closeModal = output<void>();

  readonly draft = signal<ChartSettings>({ ...DEFAULT_CHART_SETTINGS });

  constructor() {
    effect(() => {
      this.draft.set({ ...this.settings() });
    });
  }

  setMaxCandles(e: Event): void {
    const val = Number((e.target as HTMLInputElement).value);
    this.draft.update((d) => ({ ...d, maxCandles: val }));
  }

  setChartStyle(e: Event): void {
    const val = (e.target as HTMLSelectElement).value as ChartSettings['chartStyle'];
    this.draft.update((d) => ({ ...d, chartStyle: val }));
  }

  setBool(key: 'showGrid' | 'showVolume' | 'showCrosshair', e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.draft.update((d) => ({ ...d, [key]: checked }));
  }

  submit(): void {
    this.applySettings.emit(this.draft());
    this.closeModal.emit();
  }
}
