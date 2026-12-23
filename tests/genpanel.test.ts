import { expect, test } from 'vitest';
import { defaultGen } from '../src/labs/electronics/core/types';
import { arrow, digit, digitRange, focus, setField, setLoad, setWave, show, softkeys, step } from '../src/labs/electronics/core/genpanel';

const on = () => ({ ...defaultGen(), power: true });
const type = (g: ReturnType<typeof on>, s: string, unit: string) => { for (const c of s) digit(g, c); softkeys(g).find((k) => k?.l === unit)!.go(); };

test('keypad entry with a unit', () => {
  const g = on(); focus(g, 'freq'); type(g, '12.5', 'kHz'); expect(g.ch[0].freq).toBe(12500); expect(g.entry).toBe('');
  focus(g, 'amp'); type(g, '1', 'Vrms'); expect(g.ch[0].amp).toBeCloseTo(2.8284, 3);
  focus(g, 'offset'); digit(g, '2'); digit(g, '±'); softkeys(g)[0]!.go(); expect(g.ch[0].offset).toBe(-2);
});
test('limits follow model, waveform and load', () => {
  const g = on(); setField(g, 'freq', 80e6); expect(g.ch[0].freq).toBe(25e6); expect(g.msg).toMatch(/Upper limit 25/);
  setWave(g, 'ramp'); expect(g.ch[0].freq).toBe(1e6);
  setField(g, 'amp', 40); expect(g.ch[0].amp).toBe(20); setField(g, 'offset', 3); expect(g.ch[0].offset).toBe(0);
});
test('load setting halves what the display shows, not the source', () => {
  const g = on(); setField(g, 'amp', 4); setLoad(g); expect(g.ch[0].amp).toBe(2); setLoad(g); expect(g.ch[0].amp).toBe(4);
});
test('knob moves the digit under the cursor', () => {
  const g = on(); focus(g, 'freq'); expect(digitRange('freq', 1000)).toEqual([-3, 3]);
  g.digit = 2; step(g, 3); expect(g.ch[0].freq).toBe(1300); arrow(g, false); step(g, -1); expect(g.ch[0].freq).toBe(1290); step(g, 1, true); expect(g.ch[0].freq).toBe(1291);
  expect(show('freq', 1291)).toMatchObject({ text: '1.291000', unit: 'kHz' });
});
test('dBm entry needs a 50 ohm load', () => {
  const g = on(); focus(g, 'amp'); digit(g, '1'); expect(softkeys(g).some((k) => k?.l === 'dBm')).toBe(false); g.entry = ''; setLoad(g); type(g, '10', 'dBm'); expect(g.ch[0].amp).toBeCloseTo(2, 2);
});
