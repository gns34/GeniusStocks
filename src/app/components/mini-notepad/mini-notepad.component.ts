import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent } from '../icon/icon.component';
import {
  NotepadState,
  NotepadTab,
  getNoteText,
  loadNotepadState,
  normalizeNotepadSymbol,
  saveNotepadState,
  setNoteText,
} from './mini-notepad.utils';

@Component({
  selector: 'app-mini-notepad',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }
  `,
  template: `
    <aside
      class="ks-right-panel"
      role="region"
      aria-label="Mini Notepad"
      (keydown)="onKeyDown($event)"
    >
      <div class="ks-section-header">
        <span class="ks-notepad-title">
          <app-icon name="notepad" [size]="13" />
          <span>Mini Notepad</span>
        </span>
        <button
          type="button"
          class="ks-icon-btn"
          title="Close Mini Notepad (Esc)"
          aria-label="Close Mini Notepad"
          (click)="closePanel.emit()"
        >
          <app-icon name="close" [size]="13" />
        </button>
      </div>

      <div class="ks-notepad-tabs" role="tablist" aria-label="Note scope">
        <button
          type="button"
          role="tab"
          class="ks-notepad-tab"
          [class.active]="activeTab() === 'symbol'"
          [attr.aria-selected]="activeTab() === 'symbol'"
          (click)="activeTab.set('symbol')"
        >
          <span>{{ normalizedSymbol() || 'Symbol' }}</span>
          @if (hasSymbolNote()) {
            <span class="ks-notepad-dot" aria-hidden="true"></span>
          }
        </button>
        <button
          type="button"
          role="tab"
          class="ks-notepad-tab"
          [class.active]="activeTab() === 'general'"
          [attr.aria-selected]="activeTab() === 'general'"
          (click)="activeTab.set('general')"
        >
          <span>General</span>
          @if (hasGeneralNote()) {
            <span class="ks-notepad-dot" aria-hidden="true"></span>
          }
        </button>
      </div>

      <div class="ks-notepad-body">
        <textarea
          #noteInputEl
          class="ks-notepad-textarea"
          [value]="currentText()"
          [placeholder]="placeholderText()"
          [attr.aria-label]="ariaLabelText()"
          spellcheck="true"
          (input)="onTextInput($event)"
        ></textarea>
      </div>

      <div class="ks-notepad-footer">
        <span class="ks-notepad-meta" title="Automatically saved in browser">
          {{ statusLabel() }}
        </span>
        <div class="ks-notepad-actions">
          <button
            type="button"
            class="ks-btn small"
            [disabled]="!currentText()"
            title="Copy note to clipboard"
            (click)="copyCurrentNote()"
          >
            {{ copied() ? 'Copied' : 'Copy' }}
          </button>
          <button
            type="button"
            class="ks-btn small"
            [disabled]="!currentText()"
            title="Clear current note"
            (click)="clearCurrentNote()"
          >
            Clear
          </button>
        </div>
      </div>
    </aside>
  `,
})
export class MiniNotepadComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly symbol = input.required<string>();
  readonly closePanel = output<void>();

  private readonly noteInputEl = viewChild<ElementRef<HTMLTextAreaElement>>('noteInputEl');

  readonly activeTab = signal<NotepadTab>('symbol');
  readonly notepadState = signal<NotepadState>(loadNotepadState());
  readonly copied = signal<boolean>(false);

  private copyResetTimer: number | null = null;

  readonly normalizedSymbol = computed(() => normalizeNotepadSymbol(this.symbol()));

  readonly currentText = computed(() =>
    getNoteText(this.notepadState(), this.activeTab(), this.normalizedSymbol())
  );

  readonly hasSymbolNote = computed(
    () => getNoteText(this.notepadState(), 'symbol', this.normalizedSymbol()).trim().length > 0
  );

  readonly hasGeneralNote = computed(
    () => this.notepadState().general.trim().length > 0
  );

  readonly placeholderText = computed(() =>
    this.activeTab() === 'symbol'
      ? `Notes for ${this.normalizedSymbol() || 'symbol'} (entry, SL, target, setup)...`
      : 'Quick trading scratchpad & checklist...'
  );

  readonly ariaLabelText = computed(() =>
    this.activeTab() === 'symbol'
      ? `Notes for ${this.normalizedSymbol() || 'symbol'}`
      : 'General trading notes'
  );

  readonly statusLabel = computed(() => {
    const text = this.currentText();
    if (!text) return 'Auto-saved';
    const lines = text.split(/\r\n|\r|\n/).length;
    return `${text.length} chars · ${lines} ${lines === 1 ? 'line' : 'lines'}`;
  });

  constructor() {
    effect((onCleanup) => {
      const state = this.notepadState();
      const timer = window.setTimeout(() => {
        saveNotepadState(state);
      }, 150);
      onCleanup(() => window.clearTimeout(timer));
    });

    queueMicrotask(() => {
      this.noteInputEl()?.nativeElement.focus({ preventScroll: true });
    });

    this.destroyRef.onDestroy(() => {
      saveNotepadState(this.notepadState());
      if (this.copyResetTimer !== null) {
        window.clearTimeout(this.copyResetTimer);
      }
    });
  }

  onTextInput(e: Event): void {
    const value = (e.target as HTMLTextAreaElement).value;
    this.notepadState.update((state) =>
      setNoteText(state, this.activeTab(), this.normalizedSymbol(), value)
    );
  }

  clearCurrentNote(): void {
    this.notepadState.update((state) =>
      setNoteText(state, this.activeTab(), this.normalizedSymbol(), '')
    );
    this.noteInputEl()?.nativeElement.focus({ preventScroll: true });
  }

  async copyCurrentNote(): Promise<void> {
    const text = this.currentText();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        this.copied.set(true);
        if (this.copyResetTimer !== null) {
          window.clearTimeout(this.copyResetTimer);
        }
        this.copyResetTimer = window.setTimeout(() => {
          this.copied.set(false);
          this.copyResetTimer = null;
        }, 1400);
      }
    } catch {
      // ignore clipboard failures in restricted environments
    }
  }

  onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closePanel.emit();
    }
  }
}
