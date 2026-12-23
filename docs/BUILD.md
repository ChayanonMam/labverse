# การสร้างและเผยแพร่

## เว็บและ PWA

```powershell
npm install
npm run build
```

ได้ `dist/` ที่ประกอบด้วยสามส่วน

| ส่วน | เนื้อหา |
|---|---|
| ตัวแอป | หน้าแรก การตั้งค่า ตัวจัดการแล็บ (ราว 1.1 MB ส่งจริงราว 0.8 MB) |
| `labs/<แล็บ>/<รุ่น>/` | ไฟล์ของแต่ละแล็บ พร้อม `manifest.json` ที่มีขนาดและ SHA-256 ของทุกไฟล์ |
| `sw.js` | Service Worker ที่ฝังรายการไฟล์และ hash ของตัวแอป |

วางบนเว็บ HTTPS ใดก็ได้ ขั้นตอนอยู่ใน [HOSTING.md](HOSTING.md)

## ออกรุ่นใหม่

ตัวแอปกับแล็บมีเลขรุ่นแยกกัน

1. แก้ตัวแอป: เพิ่ม `version` ใน `package.json` และเขียนรายการเปลี่ยนแปลงใน `src/release.json`
2. แก้แล็บ: เพิ่ม `version` และ `notes` ใน `src/labs/<แล็บ>/module.json` ถ้าแล็บต้องใช้ความสามารถใหม่ของตัวแอป ให้เพิ่มเลขใน `core` ด้วย
3. สั่ง `npm run release`

`npm run release` จดรุ่นที่ออกไว้ใน `labs.lock.json` และหยุดถ้าไฟล์ของแล็บเปลี่ยนแต่เลขรุ่นไม่เปลี่ยน เมื่อสร้างบนเซิร์ฟเวอร์ให้ใช้ `node tools/build.mjs --live <ที่อยู่เว็บ>` ซึ่งเทียบกับเว็บที่ใช้งานอยู่แทน

**ก่อนเปลี่ยนรูปแบบข้อมูล**

- ข้อมูลโปรเจกต์ของแล็บ: เพิ่ม `FORMAT` และตัวแปลงใน `UPGRADE` ที่ `src/labs/electronics/state/project.ts` และแก้ `projectReads`, `projectWrites` ใน `module.json`
- ข้อมูลของตัวแอป: เพิ่ม `records` ใน `src/release.json` ปุ่มย้อนรุ่นจะไม่เสนอรุ่นที่อ่านข้อมูลใหม่ไม่ได้

## สิ่งที่เกิดเมื่อมีรุ่นใหม่

แอปที่เปิดอยู่ตรวจพบและแจ้งเตือน ผู้ใช้กดอัปเดตเอง แอปบันทึกงาน ดาวน์โหลดไฟล์ที่เปลี่ยน ตรวจ hash ทุกไฟล์ แล้วจึงสลับรุ่นและเปิดหน้าเดิมกลับมา ถ้าไฟล์ใดไม่ครบ รุ่นเดิมทำงานต่อ รุ่นก่อนหน้าหนึ่งรุ่นถูกเก็บไว้ให้ย้อนกลับ

## Android APK (ไม่บังคับ)

ผู้ใช้ Android ติดตั้งจากเว็บได้เลย APK มีไว้สำหรับกรณีที่ต้องแจกเป็นไฟล์


ต้องมี Android SDK (platform 37, build-tools 36) และ JDK 21 ขึ้นไป

1. ใส่ตำแหน่ง SDK ใน `android/local.properties` เช่น `sdk.dir=D\:/AndroidSDK`
2. ตั้ง `JAVA_HOME` ให้ชี้ไปที่ JDK หรือใส่ `jdk.dir=` ใน `android/local.properties`
3. สร้าง

```powershell
npm run apk
```

ได้ `release/LABVERSE-<รุ่น>.apk` และไฟล์ `.sha256` สคริปต์ลองใหม่ได้ถึง 6 ครั้งถ้าเน็ตหลุดระหว่างดาวน์โหลด และใช้ `.toolchain/gradle` เป็นที่เก็บของ Gradle ถ้ามีโฟลเดอร์นี้ (แม้ตั้ง `GRADLE_USER_HOME` ไว้) จึงไม่ต้องดาวน์โหลดซ้ำ ลบโฟลเดอร์นี้ถ้าต้องการใช้ที่เก็บร่วมของเครื่อง

เลขรุ่นมาจาก `package.json` ที่เดียว รุ่น 1.2.3 จะได้ version code 10203

### กุญแจลงลายเซ็น

`signing/labverse.jks` และ `signing/keystore.properties` ไม่อยู่ใน Git **ต้องสำรองสองไฟล์นี้ไว้ในที่ปลอดภัย** ถ้าหาย ผู้ใช้จะติดตั้งรุ่นใหม่ทับไม่ได้ ต้องถอนแอปเดิมซึ่งทำให้โปรเจกต์ในเครื่องหายไปด้วย

ถ้าจะสร้างกุญแจเอง ให้ใช้ `keytool -genkeypair` แล้วเขียน `keystore.properties` ด้วยสี่บรรทัด `storeFile`, `storePassword`, `keyAlias`, `keyPassword`

## เปิดระบบอัปเดตผ่าน GitHub Releases

1. ใส่ชื่อที่เก็บใน `package.json` ที่ `labverse.updateRepo` เช่น `"owner/labverse"` ถ้าเว้นว่างไว้ ระบบอัปเดตของ Android จะปิดอยู่
2. เพิ่มเลข `version` แล้วสั่ง `npm run apk`
3. สร้าง Release ที่มี tag เป็นเลขรุ่น เช่น `v1.0.1` แนบไฟล์ APK และใส่ค่า SHA-256 ในคำอธิบาย (GitHub ให้ค่า digest เองในรุ่นใหม่ ๆ แอปใช้ค่าใดก็ได้)

แอปจะตรวจ SHA-256, ชื่อแพ็กเกจ, ใบรับรองลายเซ็น และเลขรุ่น ก่อนส่งให้ตัวติดตั้งของ Android คำขอไปที่ GitHub ไม่มีข้อมูลผู้ใช้หรือวงจร

## เครื่องยนต์ ngspice

ไฟล์ WASM ที่คอมไพล์แล้วอยู่ใน `src/labs/electronics/engine/wasm` จึงไม่ต้องสร้างเอง ถ้าต้องการแก้ `native/ngspice/labspice.c` ต้องมี Emscripten 4.0.23 ใน `.toolchain/emsdk`, CMake 3.22 ขึ้นไป และ Ninja

```powershell
npm run engine:build
```

สคริปต์ดาวน์โหลดซอร์ส ngspice 47 มาไว้ใน `.toolchain/` เอง ตรวจ SHA-512 แล้วแก้ซอร์สตามรายการใน `native/ngspice/build.mjs` ไม่รวม XSPICE `table` (GPL) และ `tlines`
