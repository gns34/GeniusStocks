import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { SkinSettings } from '../../../types';
import {
  LIGHT_SKIN,
  THEME_PRESETS,
  ThemePreset,
  isLightSkin,
} from '../../constants/chart-defaults';

@Component({
  selector: 'app-change-skin-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal skin-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>Change Skin &amp; Theme Style</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <div class="theme-filter-bar">
            <span class="theme-section-label">Theme Presets</span>
            <div class="theme-filter-pills" role="group" aria-label="Filter theme styles">
              <button
                type="button"
                class="ks-btn small"
                [class.active]="modeFilter() === 'all'"
                (click)="modeFilter.set('all')"
              >
                All ({{ presets.length }})
              </button>
              <button
                type="button"
                class="ks-btn small"
                [class.active]="modeFilter() === 'dark'"
                (click)="modeFilter.set('dark')"
              >
                Dark
              </button>
              <button
                type="button"
                class="ks-btn small"
                [class.active]="modeFilter() === 'light'"
                (click)="modeFilter.set('light')"
              >
                Light
              </button>
            </div>
          </div>

          <div class="theme-preset-grid">
            @for (preset of filteredPresets(); track preset.id) {
              @let selected = draft().preset === preset.id;
              <button
                type="button"
                class="theme-preset-card"
                [class.selected]="selected"
                [title]="preset.description"
                (click)="applyPreset(preset)"
              >
                <div class="theme-card-top">
                  <span class="theme-card-name">{{ preset.name }}</span>
                  <span class="theme-mode-tag" [class.light]="preset.mode === 'light'">
                    {{ preset.mode === 'light' ? 'Light' : 'Dark' }}
                  </span>
                </div>
                <div
                  class="theme-card-preview"
                  [style.background]="preset.skin.chartBackground"
                  [style.border-color]="preset.skin.buttonsBackground"
                >
                  <span class="theme-preview-bar" [style.background]="preset.skin.toolbarColor"></span>
                  <span class="theme-swatches">
                    <span class="theme-dot" [style.background]="preset.skin.upCandle"></span>
                    <span class="theme-dot" [style.background]="preset.skin.downCandle"></span>
                    <span class="theme-dot" [style.background]="preset.skin.tickColor"></span>
                  </span>
                </div>
              </button>
            }
          </div>

          <!-- Live Theme Preview -->
          <div
            class="theme-live-preview"
            [style.background]="draft().chartBackground"
            [style.border-color]="draftIsLight() ? '#CBD5E1' : '#2D3548'"
          >
            <div
              class="theme-live-toolbar"
              [style.background]="draft().toolbarColor"
              [style.color]="draft().buttonsForeground"
            >
              <span>RELIANCE · D</span>
              <span
                class="theme-live-pill"
                [style.background]="draft().buttonsBackground"
                [style.color]="draft().buttonsForeground"
              >
                {{ activePresetName() }}
              </span>
            </div>
            <div class="theme-live-chart">
              <div class="theme-live-candles">
                <span class="candle up" [style.background]="draft().upCandle" style="height: 18px"></span>
                <span class="candle down" [style.background]="draft().downCandle" style="height: 12px"></span>
                <span class="candle up" [style.background]="draft().upCandle" style="height: 24px"></span>
                <span class="candle up" [style.background]="draft().upCandle" style="height: 20px"></span>
                <span class="candle down" [style.background]="draft().downCandle" style="height: 14px"></span>
                <span class="candle up" [style.background]="draft().upCandle" style="height: 28px"></span>
              </div>
              <span class="theme-live-ticks" [style.color]="draft().tickColor">2,945.50</span>
            </div>
          </div>

          <div class="theme-section-label">Customize Colors</div>
          <div class="skin-grid">
            @for (row of colorRows; track row[0]) {
              <label class="skin-row">
                <span>{{ row[1] }}</span>
                <div class="color-input-wrap">
                  <input
                    type="color"
                    [value]="getColor(row[0])"
                    (input)="setColor(row[0], $event)"
                  />
                  <code>{{ getColor(row[0]) }}</code>
                </div>
              </label>
            }
          </div>

          <label class="ks-checkbox">
            <input
              type="checkbox"
              [checked]="draft().applyToAllSheets"
              (change)="toggleApplyAll($event)"
            />
            <span>Set Current Sheet's Theme for All Sheets / Tabs</span>
          </label>
        </div>
        <div class="ks-modal-footer">
          <button class="ks-btn primary" (click)="submit()">
            Set Skin
          </button>
          <button class="ks-btn" (click)="closeModal.emit()">Cancel</button>
        </div>
      </div>
    </div>
  `,
})
export class ChangeSkinModalComponent {
  readonly skin = input.required<SkinSettings>();
  readonly applySkin = output<SkinSettings>();
  readonly closeModal = output<void>();

  readonly presets = THEME_PRESETS;
  readonly modeFilter = signal<'all' | 'dark' | 'light'>('all');
  readonly draft = signal<SkinSettings>({ ...LIGHT_SKIN });

  readonly filteredPresets = computed(() => {
    const mode = this.modeFilter();
    if (mode === 'all') return this.presets;
    return this.presets.filter((p) => p.mode === mode);
  });

  readonly draftIsLight = computed(() => isLightSkin(this.draft()));

  readonly activePresetName = computed(() => {
    const id = this.draft().preset;
    return this.presets.find((p) => p.id === id)?.name ?? 'Custom';
  });

  readonly colorRows: [keyof SkinSettings, string][] = [
    ['chartBackground', 'Chart Background'],
    ['indicatorBackground', 'Indicator Background'],
    ['toolbarColor', 'ToolBar Color'],
    ['buttonsBackground', 'Buttons Background'],
    ['buttonsForeground', 'Buttons Foreground'],
    ['tickColor', 'Tick Color'],
    ['upCandle', 'Up Candle'],
    ['downCandle', 'Down Candle'],
  ];

  constructor() {
    effect(() => {
      this.draft.set({ ...this.skin() });
    });
  }

  getColor(key: keyof SkinSettings): string {
    return String(this.draft()[key]);
  }

  setColor(key: keyof SkinSettings, e: Event): void {
    const val = (e.target as HTMLInputElement).value;
    this.draft.update((d) => ({ ...d, preset: 'custom', [key]: val }));
  }

  applyPreset(preset: ThemePreset): void {
    this.draft.update((d) => ({ ...preset.skin, applyToAllSheets: d.applyToAllSheets }));
  }

  toggleApplyAll(e: Event): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.draft.update((d) => ({ ...d, applyToAllSheets: checked }));
  }

  submit(): void {
    this.applySkin.emit(this.draft());
    this.closeModal.emit();
  }
}
