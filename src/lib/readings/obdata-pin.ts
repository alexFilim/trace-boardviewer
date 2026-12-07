import type { BoardPin } from '../types';
import type { Reading } from './schema';

/** OBDATA readings are keyed by net; when a file also contains pin targets, attach those only to the exact board pin. */
export function readingsForBoardPin(pin: Pick<BoardPin, 'number' | 'net'>, ref: string, readings: readonly Reading[]): Reading[] {
  return readings.filter(reading => {
    if (reading.source !== 'imported' || reading.provenance?.origin !== 'openboarddata') return false;
    const target = reading.target;
    if (target.ref !== undefined && target.pin !== undefined) return target.ref === ref && target.pin === pin.number;
    return !!pin.net && target.net === pin.net;
  });
}

/** Index an inspector's pins in one pass over the board family (which can hold up to 100,000 readings). */
export function indexReadingsForBoardPins(pins: readonly BoardPin[], ref: string, readings: readonly Reading[]): Map<string, Reading[]> {
  const byPin = new Map<string, Reading[]>();
  const direct = new Map(pins.map(pin => [`${ref}\u0000${pin.number}`, pin.id]));
  const byNet = new Map<string, string[]>();
  for (const pin of pins) if (pin.net) {
    const list = byNet.get(pin.net);
    if (list) list.push(pin.id); else byNet.set(pin.net, [pin.id]);
  }
  for (const reading of readings) {
    if (reading.source !== 'imported' || reading.provenance?.origin !== 'openboarddata') continue;
    const target = reading.target;
    const matchedPin = target.ref !== undefined && target.pin !== undefined ? direct.get(`${target.ref}\u0000${target.pin}`) : undefined;
    const ids = matchedPin ? [matchedPin] : target.ref === undefined && target.pin === undefined && target.net ? byNet.get(target.net) : undefined;
    for (const id of ids ?? []) {
      const list = byPin.get(id);
      if (list) list.push(reading); else byPin.set(id, [reading]);
    }
  }
  return byPin;
}
