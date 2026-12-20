import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';
import {
  PRICE_PRESETS,
  PriceRangeFilter,
  PriceSortOrder,
  parsePriceBound,
} from './market-watch-filter.utils';

@Component({
  selector: 'app-market-watch-filter',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }
  `,
  template: `
    <div
      class="ks-mw-filter-panel"
      role="region"
      aria-label="Price range and sort order filter"
      (keydown)="onKeyDown($event)"
    >
      <div class="ks-mw-filter-head">
        <span>Price Filter &amp; Order</span>
        @if (hasAnyFilter()) {
          <button
            type="button"
            class="ks-mw-filter-reset"
            (click)="resetFilter.emit()"
            title="Clear price filter and sort order"
          >
            Reset
          </button>
        }
      </div>

      <div class="ks-mw-filter-inputs">
        <label class="ks-mw-filter-field">
          <span>Min</span>
          <input
            type="number"
            min="0"
            step="any"
            placeholder="0"
            [value]="range().min"
            aria-label="Minimum price"
            (input)="onMinInput($event)"
          />
        </label>
        <span class="ks-mw-filter-dash">–</span>
        <label class="ks-mw-filter-field">
          <span>Max</span>
          <input
            type="number"
            min="0"
            step="any"
            placeholder="Any"
            [value]="range().max"
            aria-label="Maximum price"
            (input)="onMaxInput($event)"
          />
        </label>
      </div>

      @if (isInvalidRange()) {
        <div class="ks-mw-filter-warn" role="alert">
          Min price exceeds Max price
        </div>
      }

      <div class="ks-mw-filter-presets" role="group" aria-label="Quick price ranges">
        @for (preset of presets; track preset.label) {
          @let isSelected = range().min === preset.min && range().max === preset.max;
          <button
            type="button"
            class="ks-mw-chip"
            [class.active]="isSelected"
            [attr.aria-pressed]="isSelected"
            (click)="togglePreset(preset, isSelected)"
          >
            {{ preset.label }}
          </button>
        }
      </div>

      <div class="ks-mw-sort-group" role="group" aria-label="Sort by price">
        <button
          type="button"
          class="ks-mw-sort-btn"
          [class.active]="sortOrder() === 'none'"
          [attr.aria-pressed]="sortOrder() === 'none'"
          title="Default watchlist order"
          (click)="sortOrderChange.emit('none')"
        >
          Default
        </button>
        <button
          type="button"
          class="ks-mw-sort-btn"
          [class.active]="sortOrder() === 'asc'"
          [attr.aria-pressed]="sortOrder() === 'asc'"
          title="Sort price ascending (Low to High)"
          (click)="sortOrderChange.emit('asc')"
        >
          <app-icon name="arrow-up" [size]="11" /> Asc
        </button>
        <button
          type="button"
          class="ks-mw-sort-btn"
          [class.active]="sortOrder() === 'desc'"
          [attr.aria-pressed]="sortOrder() === 'desc'"
          title="Sort price descending (High to Low)"
          (click)="sortOrderChange.emit('desc')"
        >
          <app-icon name="arrow-down" [size]="11" /> Desc
        </button>
      </div>
    </div>
  `,
})
export class MarketWatchFilterComponent {
  readonly range = input.required<PriceRangeFilter>();
  readonly sortOrder = input.required<PriceSortOrder>();

  readonly rangeChange = output<PriceRangeFilter>();
  readonly sortOrderChange = output<PriceSortOrder>();
  readonly resetFilter = output<void>();
  readonly closePanel = output<void>();

  readonly presets = PRICE_PRESETS;

  readonly isInvalidRange = computed(() => {
    const minVal = parsePriceBound(this.range().min);
    const maxVal = parsePriceBound(this.range().max);
    return minVal !== null && maxVal !== null && minVal > maxVal;
  });

  readonly hasAnyFilter = computed(() => {
    const r = this.range();
    return this.sortOrder() !== 'none' || r.min.trim() !== '' || r.max.trim() !== '';
  });

  onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closePanel.emit();
    }
  }

  onMinInput(e: Event): void {
    const val = (e.target as HTMLInputElement).value;
    this.rangeChange.emit({ ...this.range(), min: val });
  }

  onMaxInput(e: Event): void {
    const val = (e.target as HTMLInputElement).value;
    this.rangeChange.emit({ ...this.range(), max: val });
  }

  togglePreset(preset: { min: string; max: string }, isSelected: boolean): void {
    this.rangeChange.emit(
      isSelected ? { min: '', max: '' } : { min: preset.min, max: preset.max }
    );
  }
}
