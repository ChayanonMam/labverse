# LABVERSE

ห้องทดลองวิศวกรรมเสมือนแบบ 3 มิติ ห้องแรกคือ Electronics and Digital Circuit ผู้ใช้หยิบชิ้นส่วน เสียบสาย หมุนลูกบิด และอ่านเครื่องมือเอง ผลทุกค่ามาจาก ngspice + XSPICE ที่คอมไพล์เป็น WebAssembly และทำงานในเครื่องผู้ใช้ ไม่ต้องมีอินเทอร์เน็ตหลังติดตั้ง

## ใช้งาน

**เปิดใช้ที่ https://chayanonmam.github.io/labverse/**

LABVERSE เป็นเว็บแอป (PWA) ใช้บน Windows, Android, แท็บเล็ต, macOS และ iPadOS ผ่านเบราว์เซอร์ที่รองรับ WebGL2 และ WebAssembly ไม่ต้องมีตัวติดตั้ง

1. เปิดเว็บ แล้วกดดาวน์โหลดแล็บ (ราว 1.6 MB) ครั้งเดียว
2. ถ้าต้องการไอคอนบนเครื่อง กด “ติดตั้งแอป” หรือบน iPad ใช้ Share > Add to Home Screen
3. หลังจากนั้นใช้งานได้โดยไม่ต้องต่อเน็ต

บน iPad แอปที่เพิ่มไว้หน้าจอหลักเก็บข้อมูลแยกจาก Safari ให้เลือกใช้ทางใดทางหนึ่ง หรือย้ายงานด้วยไฟล์สำรอง

ทดลองในเครื่องนี้ (ต้องมี Node.js 22 ขึ้นไป)

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm run preview
```

แล้วเปิด http://localhost:4173

ผลทดสอบว่าอะไรตรวจแล้วและอะไรยังไม่ได้ตรวจ อยู่ใน [docs/TESTING.md](docs/TESTING.md)

## พัฒนา

```powershell
npm run dev
```

เปิด http://localhost:5188

| คำสั่ง | ผล |
|---|---|
| `npm run build` | ตรวจชนิดข้อมูล สร้างตัวแอปและแล็บใน `dist/` |
| `npm run release` | เหมือน build และตรวจว่าแล็บที่เปลี่ยนมีเลขรุ่นใหม่ |
| `npm run preview` | เปิด `dist/` ที่พอร์ต 4173 พร้อม Service Worker |
| `npm test` | ชุดทดสอบทั้งหมด |
| `node tests/e2e/<ชื่อ>.mjs` | ทดสอบใน Chrome จริง: `install`, `update`, `data`, `carry`, `lab`, `cables`, `touch`, `trigger`, `sheet`, `pwa`, `perf`, `live` |
| `npm run apk` | (ไม่บังคับ) สร้าง APK ที่ลงลายเซ็นใน `release/` |
| `npm run engine:build` | คอมไพล์ ngspice ใหม่ (ไม่จำเป็นในการใช้งานปกติ) |

## เอกสาร

- [docs/BUILD.md](docs/BUILD.md) การสร้าง PWA, APK, เครื่องยนต์จำลอง, กุญแจลงลายเซ็น และการเผยแพร่รุ่นใหม่
- [docs/HOSTING.md](docs/HOSTING.md) โฮสต์ฟรี ข้อจำกัด และวิธีวาง
- [docs/TESTING.md](docs/TESTING.md) รายงานการทดสอบ
- [docs/MEASURED.md](docs/MEASURED.md) ค่าที่วัดได้ของทุกการทดลองเทียบกับทฤษฎี
- [docs/ACCURACY.md](docs/ACCURACY.md) ที่มาและความแม่นยำของอุปกรณ์แต่ละตัว
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) สิ่งที่ยังไม่รองรับ
- [docs/EXPERIMENT_FORMAT.md](docs/EXPERIMENT_FORMAT.md) รูปแบบใบงานสำหรับอาจารย์
- [docs/ADDING_A_LAB.md](docs/ADDING_A_LAB.md) การเพิ่มชิ้นส่วน เครื่องมือ และห้องแล็บใหม่

## โครงสร้าง

| โฟลเดอร์ | หน้าที่ |
|---|---|
| `src/labs/electronics/core` | ข้อมูลโต๊ะทดลอง ชิ้นส่วน ขั้วต่อ ผังรูบอร์ด และการแปลงสายจริงเป็น netlist |
| `src/labs/electronics/engine` | Web Worker, ngspice WASM, การเก็บสัญญาณของสโคป, การวัด |
| `src/labs/electronics/scene` | ฉาก 3 มิติ โมเดลเครื่องมือ สาย ฟิสิกส์ของสาย และการจับวาง |
| `src/labs/electronics/exp` | การทดลอง 20 เรื่อง ตัวตรวจ และการสร้างจุดเสีย |
| `src/sdk` | สัญญาระหว่างตัวแอปกับแล็บ |
| `src/sw.ts` | Service Worker: ออฟไลน์และการสลับรุ่น |
| `src/state` | ที่เก็บโปรเจกต์ ตัวจัดการแล็บ การอัปเดต การสำรองข้อมูล |
| `src/ui` | หน้าแรก โปรเจกต์ ตั้งค่า |
| `src/labs/electronics/ui` | หน้าจอของแล็บ แผงลอย ลิ้นชัก |
| `src/labs/electronics/report` | รายงาน PDF |
| `native/ngspice` | ส่วนเชื่อมภาษา C และสคริปต์คอมไพล์ |
| `android` | โปรเจกต์ Android (Capacitor) และตัวอัปเดต |
| `tools` | สร้างตัวแอปและแล็บ ตรวจโฮสต์ |
| `tests` | ชุดทดสอบอัตโนมัติ และ `tests/e2e` ที่ขับเบราว์เซอร์จริง |

ชื่อ Hantek, MCP และรุ่นอุปกรณ์เป็นของเจ้าของแต่ละราย ใช้เพื่อบอกว่าจำลองจากรุ่นใดเท่านั้น LABVERSE ไม่ได้เกี่ยวข้องกับหรือได้รับการรับรองจากผู้ผลิต

ใบอนุญาตของซอฟต์แวร์ที่ใช้อยู่ใน `public/licenses.txt` และ `docs/ngspice-COPYING.txt`
