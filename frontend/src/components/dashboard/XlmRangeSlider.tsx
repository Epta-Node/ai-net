import React from 'react';
import styles from './TaskHistoryFilterPanel.module.css';

export interface XlmRangeSliderProps {
  min: number | null;
  max: number | null;
  /** Upper end of the track. */
  limit: number;
  step?: number;
  onChange: (range: { min: number | null; max: number | null }) => void;
}

/**
 * Dual-handle range slider built from two native range inputs over one track.
 * A handle resting at the end of the track means "no bound" (null), so the
 * default state never filters anything out. The handles cannot cross.
 */
const XlmRangeSlider: React.FC<XlmRangeSliderProps> = ({
  min,
  max,
  limit,
  step = 0.5,
  onChange,
}) => {
  const low = min ?? 0;
  const high = max ?? limit;

  const setLow = (value: number) => {
    const next = Math.min(value, high);
    onChange({ min: next <= 0 ? null : next, max });
  };
  const setHigh = (value: number) => {
    const next = Math.max(value, low);
    onChange({ min, max: next >= limit ? null : next });
  };

  const lowPct = (low / limit) * 100;
  const highPct = (high / limit) * 100;

  return (
    <div className={styles.rangeSlider}>
      <div className={styles.rangeTrack} aria-hidden="true">
        <div
          className={styles.rangeFill}
          style={{ left: `${lowPct}%`, width: `${Math.max(0, highPct - lowPct)}%` }}
        />
      </div>
      <input
        type="range"
        className={styles.rangeInput}
        min={0}
        max={limit}
        step={step}
        value={low}
        aria-label="Minimum XLM"
        aria-valuetext={`${low} XLM`}
        onChange={(e) => setLow(Number(e.target.value))}
      />
      <input
        type="range"
        className={styles.rangeInput}
        min={0}
        max={limit}
        step={step}
        value={high}
        aria-label="Maximum XLM"
        aria-valuetext={max === null ? `${limit}+ XLM` : `${high} XLM`}
        onChange={(e) => setHigh(Number(e.target.value))}
      />
      <div className={styles.rangeValues}>
        <span>{low} XLM</span>
        <span>{max === null ? `${limit}+ XLM` : `${high} XLM`}</span>
      </div>
    </div>
  );
};

export default XlmRangeSlider;
