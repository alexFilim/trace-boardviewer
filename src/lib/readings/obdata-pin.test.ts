import { describe, expect, it } from 'vitest';
import type { BoardPin } from '../types';
import type { Reading } from './schema';
import { indexReadingsForBoardPins, readingsForBoardPin } from './obdata-pin';

const pin: BoardPin = { id: 'p1', componentId: 'c1', number: '2', name: 'SDA', net: 'I2C_SDA', side: 'top', radius: 0.3, shape: 'round', x: 0, y: 0 };
const reading = (id: string, target: Reading['target'], origin: 'openboarddata' | 'csv' = 'openboarddata'): Reading => ({
  id, kind: 'voltage', target, value: 3.3, unit: 'V', conditions: { power: 'powered' }, source: 'imported', license: 'ODbL-1.0',
  provenance: { origin, title: '820-00165' },
});

describe('readingsForBoardPin', () => {
  it('returns OpenBoardData readings for the exact pin and its connected net, excluding unrelated data', () => {
    const direct = reading('direct', { ref: 'U1', pin: '2', net: 'I2C_SDA' });
    const sameNet = reading('net', { net: 'I2C_SDA' });
    const otherPin = reading('other-pin', { ref: 'U1', pin: '3', net: 'I2C_SCL' });
    const otherNet = reading('other-net', { net: 'I2C_SCL' });
    const nonObd = reading('csv', { net: 'I2C_SDA' }, 'csv');

    expect(readingsForBoardPin(pin, 'U1', [direct, sameNet, otherPin, otherNet, nonObd])).toEqual([direct, sameNet]);
  });

  it('does not attach net-only readings to an unconnected pin', () => {
    expect(readingsForBoardPin({ ...pin, net: '' }, 'U1', [reading('net', { net: 'I2C_SDA' })])).toEqual([]);
  });

  it('indexes shared net readings to every connected pin in one pass', () => {
    const second = { ...pin, id: 'p2', componentId: 'c2', number: '1' };
    const shared = reading('net', { net: 'I2C_SDA' });
    const indexed = indexReadingsForBoardPins([pin, second], 'U1', [shared]);

    expect(indexed.get('p1')).toEqual([shared]);
    expect(indexed.get('p2')).toEqual([shared]);
  });
});
