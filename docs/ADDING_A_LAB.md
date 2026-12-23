# การขยาย LABVERSE

## เพิ่มใบงาน

เขียน JSON ตาม [EXPERIMENT_FORMAT.md](EXPERIMENT_FORMAT.md) ถ้าจะให้มากับแอป เพิ่มใน `src/labs/electronics/exp/lib-basic.ts` หรือ `lib-more.ts` ชุดทดสอบจะตรวจเองว่าทุกขั้นผ่านด้วยวงจรเฉลย ค่าทฤษฎีกับ solver ตรงกัน และสร้างจุดเสียได้

## เพิ่มชิ้นส่วน

1. เพิ่ม `PartDef` ใน `src/labs/electronics/core/parts.ts` ระบุขา ระยะรู พิกัด ค่าคลาดเคลื่อน และ `ref` ที่บอกที่มาของแบบจำลอง
2. เขียน `emit` ให้ส่งแบบจำลอง SPICE หรือ XSPICE ออกมา
3. เขียน `stress` ถ้าชิ้นส่วนเสียหายได้ ค่ามากกว่า 1 คือเกินพิกัด
4. ถ้าเป็นตัวถังใหม่ เพิ่มรูปทรงใน `src/labs/electronics/scene/partmodels.ts`
5. เพิ่มเทสต์เทียบกับ data sheet แล้วสั่ง `npx vitest run tests/docs.test.ts -u` เพื่อปรับ `ACCURACY.md`

ใส่ชิ้นส่วนเฉพาะเมื่อมี data sheet และแบบจำลองที่ตรวจสอบได้ ค่าที่ไม่มีในเอกสารต้องเขียนว่า approx

## เพิ่มเครื่องมือวัด

| สิ่งที่ต้องมี | อยู่ที่ |
|---|---|
| สถานะของเครื่อง | `Bench` ใน `src/labs/electronics/core/types.ts` |
| ขั้วต่อ | `src/labs/electronics/core/points.ts` |
| วงจรสมมูลของขาเข้าและขาออก | `src/labs/electronics/core/netlist.ts` |
| พิกัดและที่มา | `src/labs/electronics/core/profiles.ts` |
| ค่าคลาดเคลื่อนของโหมดสมจริง | `src/labs/electronics/core/calibration.ts` |
| โมเดล ปุ่ม และหน้าจอ | ไฟล์ใหม่ใน `src/labs/electronics/scene` ที่คืนค่า `Device` ตาม `src/labs/electronics/scene/device.ts` |

ปุ่มทุกปุ่มต้องแก้ `Bench` เท่านั้น ภาพ การคำนวณ Undo และการบันทึกจะตามมาเอง ห้ามให้ปุ่มขยับโดยไม่เปลี่ยนสถานะ

## เพิ่มห้องแล็บใหม่

แล็บคือโฟลเดอร์หนึ่งใน `src/labs/` ตัวแอปหาเองจาก `module.json` จึงไม่ต้องแก้ไฟล์ใดนอกโฟลเดอร์ของแล็บ ใช้ `src/labs/electronics` เป็นตัวอย่าง

| สิ่งที่แล็บต้องมี | อยู่ที่ |
|---|---|
| ข้อมูลรุ่น ชื่อ คำอธิบาย รุ่นของตัวแอปที่ใช้ได้ กลุ่มไฟล์ | `module.json` |
| ภาพปก | `cover.webp` |
| ตัวเชื่อมกับตัวแอป | `index.ts` ส่งออก `LabModule` ตาม `src/sdk/contract.ts` |
| รายการอุปกรณ์ | `equipment` |
| เครื่องคำนวณ | `engine` พร้อม `selfTest()` ที่แก้โจทย์เล็กซึ่งรู้คำตอบ |
| การทดลอง | `experiments()` |
| ฉากและมุมมอง | `environment` |
| วิธีจับและหมุน | `interaction` |
| สร้างและอ่านโปรเจกต์ | `projects` |
| หน้าจอ | `pages.Lab`, `pages.Experiments`, `pages.Equipment` |

### กติกา

- import ได้เฉพาะไฟล์ในโฟลเดอร์ของแล็บ, `@sdk`, React และแพ็กเกจจาก npm ชุดทดสอบ `tests/shell.test.ts` ตรวจข้อนี้
- โค้ดที่ทำงานใน Web Worker ห้าม import `@sdk`
- ใช้ฐานข้อมูลผ่าน `@sdk` เท่านั้น ห้ามโหลดไฟล์จากเว็บอื่น เพราะจะใช้แบบออฟไลน์ไม่ได้
- ลงทะเบียนงานด้วย `onWork` เพื่อให้ตัวแอปบันทึกก่อนอัปเดต และไม่อัปเดตระหว่างที่มีงานค้าง
- เมื่อคำนวณไม่ได้ ต้องแจ้งความผิดพลาด ห้ามแสดงค่าสมมติ
- ใส่แล็บใน `src/labs/` เมื่อใช้งานได้จริงแล้วเท่านั้น เพราะจะปรากฏบนหน้าแรกทันที

`npm run build` จะแยกแล็บเป็นแพ็กเกจของตัวเอง คำนวณขนาด และเพิ่มลงใน `labs/index.json` ผู้ใช้ดาวน์โหลด อัปเดต และลบได้แยกจากแล็บอื่น
