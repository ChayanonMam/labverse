// Published limits of each instrument, where they come from, and what is only an approximation.
// The accuracy document and the equipment library in the app are both generated from this table.
import type { DeviceId, GenChannel, GenWave } from './types';

export interface Spec { k: string; v: string; approx?: string }
export interface Profile { id: DeviceId; name: string; kind: string; source: string; specs: Spec[]; use: string }

/** HDG3000B family: number of channels is 2 for all; sine limit from the user manual */
export const GEN_MODELS = [
  { key: 'HDG3012B', fmax: 15e6 }, { key: 'HDG3022B', fmax: 25e6 }, { key: 'HDG3042B', fmax: 40e6 },
  { key: 'HDG3062B', fmax: 60e6 }, { key: 'HDG3082B', fmax: 80e6 }, { key: 'HDG3102B', fmax: 100e6 },
];
export const genFmax = (model: string, wave: GenWave) => {
  const f = GEN_MODELS.find((m) => m.key === model)?.fmax ?? 25e6;
  return wave === 'sine' ? f : wave === 'ramp' ? 1e6 : wave === 'noise' ? f : Math.min(f, 25e6); // non-sine limits: Approximation
};
/** peak volts available at the connector into the configured load */
export const genPeak = (load: GenChannel['load']) => (load === '50' ? 5 : 10);
export const GEN_MIN_VPP = 1e-3;

export const PROFILES: Profile[] = [
  { id: 'trainer', name: 'MCP M21-7000A', kind: 'ชุดทดลองอนาลอก-ดิจิทัล', source: 'หน้าเว็บผู้ผลิต mcpsh.com (รหัสสินค้า 186) และภาพถ่ายสินค้า',
    use: 'จ่ายไฟ DC ต่อวงจรบนบอร์ดทดลอง ป้อนลอจิก และดูสถานะด้วย LED',
    specs: [
      { k: 'บอร์ดทดลอง', v: '2,820 จุด' }, { k: 'ไฟคงที่', v: '+5 V / 1 A, −5 V / 1 A' }, { k: 'ไฟปรับค่า', v: '0…+15 V และ 0…−15 V / 1 A' },
      { k: 'จำกัดกระแส', v: '1 A แบบกระแสคงที่', approx: 'ผู้ผลิตระบุพิกัด 1 A แต่ไม่ระบุรูปแบบวงจรป้องกัน' }, { k: 'ความต้านทานภายในแหล่งจ่าย', v: '0.05 Ω', approx: 'ไม่มีข้อมูลจากผู้ผลิต' },
      { k: 'Function Generator', v: '0.1 Hz–2 MHz ไซน์ สามเหลี่ยม สี่เหลี่ยม 0–10 Vpp, TTL 4 Vpp' }, { k: 'เครื่องนับ', v: '1 Hz–99.999999 MHz, คาบ TH/TL, 8 หลัก' },
      { k: 'โพเทนชิออมิเตอร์', v: '100 kΩ และ 1 kΩ' }, { k: 'LED ลอจิก', v: '16 ดวง เกณฑ์ HIGH 2.2 V', approx: 'ระดับตัดสินไม่ได้ระบุ ใช้ค่ากลางระดับ TTL' },
      { k: 'ลำโพง', v: '8 Ω', approx: 'หน้าเว็บผู้ผลิตระบุกำลัง 0.25 W และ 0.5 W ไม่ตรงกัน' }, { k: 'ตำแหน่งบนแผง', v: '±3 mm', approx: 'วัดจากภาพถ่ายสินค้า' }] },
  { id: 'scope', name: 'Hantek DSO4104B', kind: 'ออสซิลโลสโคปดิจิทัล 4 ช่อง', source: 'หน้าสินค้า hantek.com และคู่มือ DSO4000BC',
    use: 'ดูรูปคลื่นตามเวลา วัดความถี่ แรงดัน เฟส และจับสัญญาณครั้งเดียว',
    specs: [
      { k: 'แบนด์วิดท์', v: '100 MHz (6 MHz เมื่อโพรบอยู่ที่ 1X, 20 MHz เมื่อเปิด BW Limit)' }, { k: 'อัตราสุ่ม', v: '1 GSa/s, 8 บิต' }, { k: 'ฐานเวลา', v: '2 ns/div–100 s/div' },
      { k: 'ความไวแนวตั้ง', v: '500 µV–10 V/div' }, { k: 'ความคลาดเคลื่อน DC', v: '±3 % (±4 % ต่ำกว่า 10 mV/div)' }, { k: 'อินพุต', v: '1 MΩ ∥ 20 pF' },
      { k: 'ทริกเกอร์', v: 'Edge ขาขึ้น ขาลง หรือทั้งสองขา, Auto/Normal/Single, ระดับ ±4 div, Holdoff 20 ns–10 s' }, { k: 'เวลารอของโหมด Auto', v: '0.11 s แล้วเก็บภาพเองถ้ายังไม่ทริก', approx: 'คู่มือบอกว่าเก็บภาพเองได้แต่ไม่ระบุเวลารอ' }, { k: 'Roll', v: 'เลือกได้ตั้งแต่ 100 ms/div' }, { k: 'สัญญาณสอบเทียบ', v: '2 Vpp 1 kHz' },
      { k: 'ผลตอบสนองความถี่', v: 'ขั้วเดียว', approx: 'รูปร่างจริงของวงจรหน้าไม่ถูกเปิดเผย' }, { k: 'AC coupling', v: 'จุดตัด 5 Hz', approx: 'คู่มือไม่ระบุ' }, { k: 'สัญญาณรบกวน', v: '0.05 div', approx: 'ใช้ในโหมด Realistic' }] },
  { id: 'gen', name: 'Hantek HDG3000B', kind: 'เครื่องกำเนิดสัญญาณ 2 ช่อง', source: 'คู่มือผู้ใช้ HDG3000B (hantek.com, 2024-08-20)',
    use: 'ป้อนสัญญาณไซน์ สี่เหลี่ยม แรมป์ พัลส์ และนอยส์ให้วงจร',
    specs: [
      { k: 'รุ่นย่อย', v: GEN_MODELS.map((m) => `${m.key.slice(3)} ${m.fmax / 1e6} MHz`).join(', ') }, { k: 'อัตราสุ่ม', v: '250 MSa/s, 16 บิต' }, { k: 'ค่าเริ่มต้น', v: '1 kHz, 200 mVpp, 0 V, 0°, 50 %' }, { k: 'เอาต์พุต', v: '50 Ω' },
      { k: 'แอมพลิจูดสูงสุด', v: '20 Vpp ที่ High-Z, 10 Vpp ที่ 50 Ω', approx: 'คู่มือไม่ระบุตัวเลข ใช้ค่าทั่วไปของเครื่องระดับเดียวกัน' },
      { k: 'ความถี่สูงสุดของสี่เหลี่ยม/พัลส์', v: '25 MHz', approx: 'คู่มือไม่ระบุแยกตามรูปคลื่น' }, { k: 'ความถี่สูงสุดของแรมป์', v: '1 MHz', approx: 'คู่มือไม่ระบุแยกตามรูปคลื่น' },
      { k: 'เฟสระหว่างสองช่อง', v: 'ตรงตามที่ตั้งเมื่อความถี่เท่ากันหรือเป็นจำนวนเท่ากัน', approx: 'จำลองให้สองช่องใช้นาฬิกาเดียวกันเสมอ ยังไม่ได้เทียบกับเครื่องจริง' },
      { k: 'ไม่ได้จำลอง', v: 'Sweep, Modulation, Burst, Arbitrary' }] },
  { id: 'meter', name: 'มัลติมิเตอร์แบบเข็ม', kind: 'มัลติมิเตอร์อนาลอกทั่วไป', source: 'ไม่ได้อ้างอิงรุ่นใดรุ่นหนึ่ง ใช้ค่าทั่วไปของมิเตอร์ 20 kΩ/V',
    use: 'วัดแรงดัน กระแส และความต้านทาน พร้อมผลโหลดของมิเตอร์',
    specs: [
      { k: 'DC V', v: '0.5–1000 V, 20 kΩ/V', approx: 'รุ่นทั่วไป' }, { k: 'AC V', v: '10–1000 V, 8 kΩ/V, ตอบสนองค่าเฉลี่ย', approx: 'รุ่นทั่วไป' }, { k: 'DC A', v: '50 µA–0.25 A, ตกคร่อม 0.25 V', approx: 'รุ่นทั่วไป' },
      { k: 'Ω', v: '×1–×10k, กลางสเกล 20', approx: 'รุ่นทั่วไป' }, { k: 'ฟิวส์', v: '0.5 A' }, { k: 'เข็ม', v: 'อันดับสอง 1.1 Hz ζ 0.72', approx: 'ไม่มีข้อมูลจากรุ่นจริง' }] },
];
export const PROFILE = new Map(PROFILES.map((p) => [p.id, p]));
