import { Switch, saveSettings } from '@sdk';
import { useLab } from '../state/store';
/** settings that belong to this lab */
export function Helpers() {
  const s = useLab((x) => x.settings);
  return <div className="sets"><section><h3>ตัวช่วยในแล็บอิเล็กทรอนิกส์</h3><Switch on={s.showRow} set={(showRow) => saveSettings({ showRow })} label="แสดงรูที่ต่อถึงกันบนบอร์ด" sub="จุดสีอำพันบนแถวเดียวกันระหว่างเสียบสาย" /><Switch on={s.warnings} set={(warnings) => saveSettings({ warnings })} label="เตือนเมื่อต่อวงจรผิดปกติ" sub="ปิดได้ถ้าอยากหาปัญหาเอง อุปกรณ์ที่เสียหายยังแจ้งเสมอ" /></section></div>;
}
