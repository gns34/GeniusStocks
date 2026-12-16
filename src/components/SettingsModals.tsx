import React, { useState } from 'react';
import {
  ChartSettings,
  DrawingObject,
  IndicatorConfig,
  IndicatorKind,
  SkinSettings,
} from '../types';
import { defaultIndicator } from '../utils/indicators';
import { GearIcon, TrashIcon } from './Icons';

export const DARK_SKIN: SkinSettings = {
  preset: 'dark',
  chartBackground: '#131722',
  indicatorBackground: '#131722',
  toolbarColor: '#1E2130',
  buttonsBackground: '#2A2E39',
  buttonsForeground: '#D1D4DC',
  tickColor: '#B2B5BE',
  upCandle: '#26A69A',
  downCandle: '#EF5350',
  applyToAllSheets: true,
};

export const LIGHT_SKIN: SkinSettings = {
  preset: 'light',
  chartBackground: '#FDFDFD',
  indicatorBackground: '#F8F9FA',
  toolbarColor: '#F0F3FA',
  buttonsBackground: '#E0E3EB',
  buttonsForeground: '#333333',
  tickColor: '#666666',
  upCandle: '#107C10',
  downCandle: '#E81123',
  applyToAllSheets: true,
};

/* ---------- Change Skin Modal (changeskin.baml) ---------- */
export const ChangeSkinModal: React.FC<{
  skin: SkinSettings;
  onApply: (next: SkinSettings) => void;
  onClose: () => void;
}> = ({ skin, onApply, onClose }) => {
  const [draft, setDraft] = useState<SkinSettings>(skin);

  const colorRows: [keyof SkinSettings, string][] = [
    ['chartBackground', 'Chart Background'],
    ['indicatorBackground', 'Indicator Background'],
    ['toolbarColor', 'ToolBar Color'],
    ['buttonsBackground', 'Buttons Background'],
    ['buttonsForeground', 'Buttons Foreground'],
    ['tickColor', 'Tick Color'],
    ['upCandle', 'Up Candle'],
    ['downCandle', 'Down Candle'],
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Change Skin</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <div className="preset-row">
            <button className="ks-btn" onClick={() => setDraft({ ...DARK_SKIN, applyToAllSheets: draft.applyToAllSheets })}>
              Dark Preset (#131722)
            </button>
            <button className="ks-btn" onClick={() => setDraft({ ...LIGHT_SKIN, applyToAllSheets: draft.applyToAllSheets })}>
              Light Preset (#F8F9FA)
            </button>
          </div>
          <div className="skin-grid">
            {colorRows.map(([key, label]) => (
              <label key={key} className="skin-row">
                <span>{label}</span>
                <div className="color-input-wrap">
                  <input
                    type="color"
                    value={String(draft[key])}
                    onChange={(e) =>
                      setDraft({ ...draft, preset: 'custom', [key]: e.target.value })
                    }
                  />
                  <code>{String(draft[key])}</code>
                </div>
              </label>
            ))}
          </div>
          <label className="ks-checkbox">
            <input
              type="checkbox"
              checked={draft.applyToAllSheets}
              onChange={(e) => setDraft({ ...draft, applyToAllSheets: e.target.checked })}
            />
            <span>Set Current Sheet&apos;s Theme for All Sheets / Tabs</span>
          </label>
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={() => { onApply(draft); onClose(); }}>
            Set Skin
          </button>
          <button className="ks-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Max Candles & Chart Settings (barsnumwin.baml) ---------- */
export const ChartSettingsModal: React.FC<{
  settings: ChartSettings;
  onApply: (next: ChartSettings) => void;
  onClose: () => void;
}> = ({ settings, onApply, onClose }) => {
  const [draft, setDraft] = useState<ChartSettings>(settings);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Max Number of Candles &amp; Chart Settings</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <label className="ks-field">
            <span>Set Max Number of Candles in Chart ({draft.maxCandles})</span>
            <input
              type="range"
              min={30}
              max={260}
              value={draft.maxCandles}
              onChange={(e) => setDraft({ ...draft, maxCandles: Number(e.target.value) })}
            />
          </label>
          <label className="ks-field">
            <span>Chart Style</span>
            <select
              value={draft.chartStyle}
              onChange={(e) => setDraft({ ...draft, chartStyle: e.target.value as ChartSettings['chartStyle'] })}
            >
              <option value="candles">Candlesticks</option>
              <option value="ohlc">OHLC Bars</option>
              <option value="line">Line Chart</option>
            </select>
          </label>
          <label className="ks-checkbox">
            <input type="checkbox" checked={draft.showGrid} onChange={(e) => setDraft({ ...draft, showGrid: e.target.checked })} />
            <span>Show Gridlines</span>
          </label>
          <label className="ks-checkbox">
            <input type="checkbox" checked={draft.showVolume} onChange={(e) => setDraft({ ...draft, showVolume: e.target.checked })} />
            <span>Show Volume Histogram (Below Chart)</span>
          </label>
          <label className="ks-checkbox">
            <input type="checkbox" checked={draft.showCrosshair} onChange={(e) => setDraft({ ...draft, showCrosshair: e.target.checked })} />
            <span>Show Crosshair</span>
          </label>
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={() => { onApply(draft); onClose(); }}>Okay</button>
          <button className="ks-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Add / Edit Indicator (addindicators.baml & indicators/*.baml) ---------- */
const INDICATOR_CATALOG: { kind: IndicatorKind; label: string; desc: string }[] = [
  { kind: 'MA', label: 'Moving Average (MA)', desc: 'SMA / EMA trend overlay' },
  { kind: 'BB', label: 'Bollinger Bands (BB)', desc: 'Volatility envelope overlay' },
  { kind: 'RSI', label: 'Relative Strength Index (RSI)', desc: 'Momentum oscillator below chart' },
  { kind: 'ADX', label: 'Average Directional Index (ADX)', desc: 'Trend strength below chart' },
  { kind: 'SCO', label: 'Stochastic Oscillator (SCO)', desc: '%K / %D momentum below chart' },
  { kind: 'PIVOT', label: 'Pivot Points', desc: 'Support/Resistance levels overlay' },
  { kind: 'ZIGZAG', label: 'ZigZag', desc: 'Swing high/low filter overlay' },
  { kind: 'KEYZONE', label: 'KeyZone S/R', desc: 'Supply/Demand zone overlay' },
];

export const IndicatorModal: React.FC<{
  editing: IndicatorConfig | null;
  activeIndicators?: IndicatorConfig[];
  onEdit?: (ind: IndicatorConfig) => void;
  onDelete?: (id: string) => void;
  onSave: (ind: IndicatorConfig) => void;
  onClose: () => void;
}> = ({ editing, activeIndicators = [], onEdit, onDelete, onSave, onClose }) => {
  const [selectedKind, setSelectedKind] = useState<IndicatorKind>(editing?.kind ?? 'MA');
  const [draft, setDraft] = useState<IndicatorConfig>(editing ?? defaultIndicator('MA'));

  const handleKindChange = (k: IndicatorKind) => {
    setSelectedKind(k);
    setDraft(defaultIndicator(k));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>{editing ? `Edit Indicator — ${editing.name}` : 'Add Indicators'}</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          {!editing && (
            <label className="ks-field">
              <span>Select Indicator</span>
              <select value={selectedKind} onChange={(e) => handleKindChange(e.target.value as IndicatorKind)}>
                {INDICATOR_CATALOG.map((c) => (
                  <option key={c.kind} value={c.kind}>{c.label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="ks-field">
            <span>Length / Period</span>
            <input type="number" min={2} max={200} value={draft.length} onChange={(e) => setDraft({ ...draft, length: Number(e.target.value) })} />
          </label>
          {draft.kind === 'MA' && (
            <label className="ks-field">
              <span>MA Type</span>
              <select value={draft.maType ?? 'SMA'} onChange={(e) => setDraft({ ...draft, maType: e.target.value as 'SMA' | 'EMA' })}>
                <option value="SMA">Simple (SMA)</option>
                <option value="EMA">Exponential (EMA)</option>
              </select>
            </label>
          )}
          {(draft.kind === 'BB' || draft.kind === 'RSI' || draft.kind === 'ZIGZAG' || draft.kind === 'SCO') && (
            <label className="ks-field">
              <span>
                {draft.kind === 'BB' ? 'StdDev Multiplier' : draft.kind === 'ZIGZAG' ? 'Deviation %' : 'Overbought Level'}
              </span>
              <input type="number" step="0.5" value={draft.param2} onChange={(e) => setDraft({ ...draft, param2: Number(e.target.value) })} />
            </label>
          )}
          {(draft.kind === 'RSI' || draft.kind === 'SCO') && (
            <label className="ks-field">
              <span>{draft.kind === 'RSI' ? 'Oversold Level' : '%D Smoothing'}</span>
              <input type="number" value={draft.param3} onChange={(e) => setDraft({ ...draft, param3: Number(e.target.value) })} />
            </label>
          )}
          <label className="skin-row">
            <span>Indicator Color</span>
            <div className="color-input-wrap">
              <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
              <code>{draft.color}</code>
            </div>
          </label>
          {!editing && activeIndicators.length > 0 && (
            <div className="ks-field" style={{ marginTop: 6 }}>
              <span>Active Indicators ({activeIndicators.length})</span>
              <div className="scan-table-wrap" style={{ maxHeight: 150 }}>
                {activeIndicators.map((ind) => (
                  <div key={ind.id} className="ks-list-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: ind.color }} />
                      <span>{ind.name} ({ind.length})</span>
                    </div>
                    <div className="ks-ind-actions">
                      {onEdit && (
                        <button type="button" className="ks-icon-btn" title="Edit Indicator" onClick={() => onEdit(ind)}>
                          <GearIcon />
                        </button>
                      )}
                      {onDelete && (
                        <button type="button" className="ks-icon-btn" title="Delete Indicator" onClick={() => onDelete(ind.id)}>
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn primary" onClick={() => { onSave(draft); onClose(); }}>Okay</button>
          <button className="ks-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

/* ---------- Drawing Tool Properties (dtools/*.baml) ---------- */
export const DrawingPropsModal: React.FC<{
  drawing: DrawingObject;
  onSave: (updated: DrawingObject) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({ drawing, onSave, onDelete, onClose }) => {
  const [props, setProps] = useState(drawing.props);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="ks-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ks-modal-header">
          <span>Drawing Tool Properties ({drawing.type.toUpperCase()})</span>
          <button className="ks-close" onClick={onClose}>×</button>
        </div>
        <div className="ks-modal-body">
          <label className="skin-row">
            <span>Select Color</span>
            <div className="color-input-wrap">
              <input type="color" value={props.color} onChange={(e) => setProps({ ...props, color: e.target.value })} />
              <code>{props.color}</code>
            </div>
          </label>
          <label className="ks-field">
            <span>Line Thickness ({props.thickness}px)</span>
            <input type="range" min={1} max={5} value={props.thickness} onChange={(e) => setProps({ ...props, thickness: Number(e.target.value) })} />
          </label>
          <label className="ks-field">
            <span>Opacity ({Math.round(props.opacity * 100)}%)</span>
            <input type="range" min={0.2} max={1} step={0.1} value={props.opacity} onChange={(e) => setProps({ ...props, opacity: Number(e.target.value) })} />
          </label>
          <label className="ks-checkbox">
            <input type="checkbox" checked={props.dashed} onChange={(e) => setProps({ ...props, dashed: e.target.checked })} />
            <span>Dashed Line</span>
          </label>
          {drawing.type === 'hline' && (
            <>
              <label className="ks-checkbox">
                <input type="checkbox" checked={props.extendLeft} onChange={(e) => setProps({ ...props, extendLeft: e.target.checked })} />
                <span>Left Extended</span>
              </label>
              <label className="ks-checkbox">
                <input type="checkbox" checked={props.extendRight} onChange={(e) => setProps({ ...props, extendRight: e.target.checked })} />
                <span>Right Extended</span>
              </label>
            </>
          )}
          {drawing.type === 'fib' && (
            <div className="fib-grid">
              <label className="ks-checkbox"><input type="checkbox" checked={props.fib236} onChange={(e) => setProps({ ...props, fib236: e.target.checked })} /><span>Show 23.6%</span></label>
              <label className="ks-checkbox"><input type="checkbox" checked={props.fib382} onChange={(e) => setProps({ ...props, fib382: e.target.checked })} /><span>Show 38.2%</span></label>
              <label className="ks-checkbox"><input type="checkbox" checked={props.fib618} onChange={(e) => setProps({ ...props, fib618: e.target.checked })} /><span>Show 61.8%</span></label>
              <label className="ks-checkbox"><input type="checkbox" checked={props.fib786} onChange={(e) => setProps({ ...props, fib786: e.target.checked })} /><span>Show 78.6%</span></label>
            </div>
          )}
        </div>
        <div className="ks-modal-footer">
          <button className="ks-btn danger" onClick={() => { onDelete(drawing.id); onClose(); }}>Delete</button>
          <button className="ks-btn primary" onClick={() => { onSave({ ...drawing, props }); onClose(); }}>Apply</button>
        </div>
      </div>
    </div>
  );
};
