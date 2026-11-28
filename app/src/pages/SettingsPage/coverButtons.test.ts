import { describe, expect, it } from 'vitest';
import { getSettings } from '../../mocks/mockData';
import { coverButtonsPatch, coverButtonsPath, POD5_HUB_GESTURES, readCoverButtons } from './coverButtons';

const pod5HubSide = () => ({
  ...structuredClone(getSettings().left),
  taps: {
    doubleTap: { type: 'temperature', change: 'decrement', amount: 2 },
    tripleTap: { type: 'temperature', change: 'increment', amount: 2 },
    quadTap: { type: 'base_control', behavior: 'toggle_preset' },
    logoDouble: { temperatureF: 55, minutes: 0 },
  },
} as ReturnType<typeof getSettings>['left']);

describe('cover buttons', () => {
  it('picks the path from the hub, never guessing', () => {
    expect(coverButtonsPath('Pod 5', 'Pod 5')).toBe('taps');
    expect(coverButtonsPath('Pod 5', 'Pod 4')).toBeNull();
    expect(coverButtonsPath('Pod 5', undefined)).toBeNull();
    expect(coverButtonsPath('Pod 4', 'Pod 5')).toBe('buttons');
    expect(coverButtonsPath('Pod 4', 'Pod 4')).toBeNull();
    expect(coverButtonsPath('Version not found', 'Pod 5')).toBeNull();
    expect(coverButtonsPath(undefined, undefined)).toBeNull();
  });

  it('maps a Pod 5 hub\'s plus to the triple tap, minus to the double tap and the logo to the quad tap', () => {
    // Inferred from the Pod's logs; the logo is not checked on hardware yet. Change both together.
    expect(POD5_HUB_GESTURES).toEqual({ plus: 'tripleTap', minus: 'doubleTap', logo: 'quadTap' });
  });

  it('reads and saves the buttons settings on a Pod 4 hub', () => {
    const side = getSettings().left;
    const values = readCoverButtons('buttons', side)!;
    expect(values).toEqual({ stepF: 1, swapped: false, logoF: 80, boostF: 55, boostMinutes: 0 });
    expect(coverButtonsPatch('buttons', values, { stepF: 3 })).toEqual({ buttons: { stepF: 3 } });
    expect(coverButtonsPatch('buttons', values, { swapped: true })).toEqual({ buttons: { invertButtons: true } });
    expect(coverButtonsPatch('buttons', values, { logoF: 76 })).toEqual({ buttons: { favoriteTemperatureF: 76 } });
  });

  it('reads the center temperature on a Pod 5 hub', () => {
    expect(readCoverButtons('taps', pod5HubSide())).toEqual({ logoF: null, boostF: 55, boostMinutes: 0 });
    const side = pod5HubSide();
    side.taps.quadTap = { type: 'set_temperature', temperatureF: 77 };
    expect(readCoverButtons('taps', side)?.logoF).toBe(77);
  });

  it('saves the center action whole on a Pod 5 hub', () => {
    const values = { logoF: null, boostF: 55, boostMinutes: 0 };
    expect(coverButtonsPatch('taps', values, { logoF: 80 })).toEqual({ taps: { quadTap: { type: 'set_temperature', temperatureF: 80 } } });
    expect(coverButtonsPatch('taps', { ...values, logoF: 80 }, { logoF: null })).toEqual({
      taps: { quadTap: { type: 'base_control', behavior: 'toggle_preset' } },
    });
  });

  it('reads and saves the boost on a Pod 5 hub and ignores it on a Pod 4 hub', () => {
    const side = pod5HubSide();
    side.taps.logoDouble = { temperatureF: 60, minutes: 3 };
    const values = readCoverButtons('taps', side)!;
    expect(values).toMatchObject({ boostF: 60, boostMinutes: 3 });
    expect(coverButtonsPatch('taps', values, { boostMinutes: 5 })).toEqual({ taps: { logoDouble: { temperatureF: 60, minutes: 5 } } });
    expect(coverButtonsPatch('taps', values, { boostF: 70 })).toEqual({ taps: { logoDouble: { temperatureF: 70, minutes: 3 } } });
    const buttons = readCoverButtons('buttons', getSettings().left)!;
    expect(coverButtonsPatch('buttons', buttons, { boostMinutes: 5 })).toEqual({});
    expect(coverButtonsPatch('buttons', buttons, { boostF: 60 })).toEqual({});
  });

  it('reads nothing from settings the app could not read', () => {
    expect(readCoverButtons('buttons', { ...getSettings().left, buttons: undefined } as never)).toBeNull();
    expect(readCoverButtons('taps', { ...getSettings().left, taps: undefined } as never)).toBeNull();
  });
});
