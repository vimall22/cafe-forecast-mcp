// Loads the committed snapshot. The server reads it and nothing else: no network,
// no environment variables, no writes. It is deep-frozen, so no tool can change it.

import raw from '../data/snapshot.json' with { type: 'json' };
import type { Snapshot } from './snapshot-types.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export const snapshot: Snapshot = deepFreeze(raw as unknown as Snapshot);

export const DATA_NOTICE = snapshot.meta.dataNotice;

/** "Forecast LC-2026-10-14, made Wednesday 14 October 2026, 7:00am." */
export const asOfLine = () => `Forecast ${snapshot.meta.forecastVersion}, made ${snapshot.meta.asOf.label}.`;
