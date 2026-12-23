// Fixed instrument errors used in Realistic mode. Each value is one plausible instrument inside the
// maker's published tolerance; it is not a measurement of a real unit (Approximation).
export const CAL = {
  /** DSO4104B: DC gain +-3 % */
  scopeGain: [1.012, 0.991, 1.006, 0.985],
  /** offset in divisions */
  scopeOffset: [0.03, -0.02, 0.01, -0.04],
  /** analog multimeter: +-3 % of full scale is typical for the class */
  meterFs: 0.008,
  /** HDG3000B amplitude and M21-7000A supply errors */
  genAmp: [1.004, 0.997],
  supply: { p5: 1.008, n5: 0.994 },
};
