import { ChangeDetectionStrategy, Component, output, signal } from '@angular/core';
import { CandleBar } from '../../../types';

@Component({
  selector: 'app-data-import-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>Import Symbols / Update EOD Data</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <p class="muted-note">
            Load any GeniusStocks <code>.txt</code> or <code>.csv</code> file formatted as
            <code>Date,Open,High,Low,Close,Volume,OI</code>.
          </p>
          <label class="ks-field">
            <span>Symbol Name</span>
            <input type="text" [value]="symName()" (input)="onSymInput($event)" />
          </label>
          <input type="file" accept=".txt,.csv" (change)="handleFile($event)" />
          @if (status()) {
            <p class="status-ok">{{ status() }}</p>
          }
        </div>
        <div class="ks-modal-footer">
          <button class="ks-btn primary" (click)="closeModal.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
})
export class DataImportModalComponent {
  readonly importBars = output<{ symbol: string; bars: CandleBar[] }>();
  readonly closeModal = output<void>();

  readonly symName = signal<string>('CUSTOM_SYM');
  readonly status = signal<string>('');

  onSymInput(e: Event): void {
    this.symName.set((e.target as HTMLInputElement).value);
  }

  async handleFile(e: Event): Promise<void> {
    const inputEl = e.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.trim().split(/\r?\n/);
    const parsed: CandleBar[] = [];
    for (const ln of lines) {
      const parts = ln.split(',').map((s) => s.trim());
      if (parts.length < 6) continue;
      const o = parseFloat(parts[1]);
      const h = parseFloat(parts[2]);
      const l = parseFloat(parts[3]);
      const c = parseFloat(parts[4]);
      const v = parseFloat(parts[5]);
      const oi = parts[6] ? parseFloat(parts[6]) : 0;
      if (Number.isFinite(o) && Number.isFinite(c)) {
        parsed.push({ date: parts[0], open: o, high: h, low: l, close: c, volume: v, oi });
      }
    }
    if (parsed.length > 0) {
      const cleanSym =
        this.symName().trim().toUpperCase() || file.name.replace(/\.[^.]+$/, '').toUpperCase();
      this.importBars.emit({ symbol: cleanSym, bars: parsed });
      this.status.set(`Imported ${parsed.length} OHLCV bars for ${cleanSym}!`);
    } else {
      this.status.set('No valid Date,O,H,L,C,V[,OI] rows found.');
    }
  }
}
