import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { DrawingObject, DrawingProps } from '../../../types';
import { DEFAULT_DRAWING_PROPS } from '../../constants/chart-defaults';

@Component({
  selector: 'app-drawing-props-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <div class="modal-backdrop" (click)="closeModal.emit()">
      <div class="ks-modal" (click)="$event.stopPropagation()">
        <div class="ks-modal-header">
          <span>Drawing Tool Properties ({{ drawing().type.toUpperCase() }})</span>
          <button class="ks-close" (click)="closeModal.emit()">×</button>
        </div>
        <div class="ks-modal-body">
          <label class="skin-row">
            <span>Select Color</span>
            <div class="color-input-wrap">
              <input type="color" [value]="props().color" (input)="setColor($event)" />
              <code>{{ props().color }}</code>
            </div>
          </label>
          <label class="ks-field">
            <span>Line Thickness ({{ props().thickness }}px)</span>
            <input
              type="range"
              min="1"
              max="5"
              [value]="props().thickness"
              (input)="setNumber('thickness', $event)"
            />
          </label>
          <label class="ks-field">
            <span>Opacity ({{ Math.round(props().opacity * 100) }}%)</span>
            <input
              type="range"
              min="0.2"
              max="1"
              step="0.1"
              [value]="props().opacity"
              (input)="setNumber('opacity', $event)"
            />
          </label>
          <label class="ks-checkbox">
            <input
              type="checkbox"
              [checked]="props().dashed"
              (change)="setBool('dashed', $event)"
            />
            <span>Dashed Line</span>
          </label>
          @if (drawing().type === 'hline') {
            <label class="ks-checkbox">
              <input
                type="checkbox"
                [checked]="props().extendLeft"
                (change)="setBool('extendLeft', $event)"
              />
              <span>Left Extended</span>
            </label>
            <label class="ks-checkbox">
              <input
                type="checkbox"
                [checked]="props().extendRight"
                (change)="setBool('extendRight', $event)"
              />
              <span>Right Extended</span>
            </label>
          }
          @if (drawing().type === 'fib') {
            <div class="fib-grid">
              <label class="ks-checkbox">
                <input
                  type="checkbox"
                  [checked]="props().fib236"
                  (change)="setBool('fib236', $event)"
                />
                <span>Show 23.6%</span>
              </label>
              <label class="ks-checkbox">
                <input
                  type="checkbox"
                  [checked]="props().fib382"
                  (change)="setBool('fib382', $event)"
                />
                <span>Show 38.2%</span>
              </label>
              <label class="ks-checkbox">
                <input
                  type="checkbox"
                  [checked]="props().fib618"
                  (change)="setBool('fib618', $event)"
                />
                <span>Show 61.8%</span>
              </label>
              <label class="ks-checkbox">
                <input
                  type="checkbox"
                  [checked]="props().fib786"
                  (change)="setBool('fib786', $event)"
                />
                <span>Show 78.6%</span>
              </label>
            </div>
          }
        </div>
        <div class="ks-modal-footer">
          <button class="ks-btn danger" (click)="remove()">Delete</button>
          <button class="ks-btn primary" (click)="apply()">Apply</button>
        </div>
      </div>
    </div>
  `,
})
export class DrawingPropsModalComponent {
  readonly drawing = input.required<DrawingObject>();
  readonly saveDrawing = output<DrawingObject>();
  readonly deleteDrawing = output<string>();
  readonly closeModal = output<void>();

  readonly Math = Math;
  readonly props = signal<DrawingProps>({ ...DEFAULT_DRAWING_PROPS });

  constructor() {
    effect(() => {
      this.props.set({ ...this.drawing().props });
    });
  }

  setColor(e: Event): void {
    const val = (e.target as HTMLInputElement).value;
    this.props.update((p) => ({ ...p, color: val }));
  }

  setNumber(key: 'thickness' | 'opacity', e: Event): void {
    const val = Number((e.target as HTMLInputElement).value);
    this.props.update((p) => ({ ...p, [key]: val }));
  }

  setBool(
    key: 'dashed' | 'extendLeft' | 'extendRight' | 'fib236' | 'fib382' | 'fib618' | 'fib786',
    e: Event
  ): void {
    const checked = (e.target as HTMLInputElement).checked;
    this.props.update((p) => ({ ...p, [key]: checked }));
  }

  remove(): void {
    this.deleteDrawing.emit(this.drawing().id);
    this.closeModal.emit();
  }

  apply(): void {
    this.saveDrawing.emit({ ...this.drawing(), props: this.props() });
    this.closeModal.emit();
  }
}
