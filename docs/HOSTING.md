# วาง LABVERSE บนโฮสต์ฟรี

LABVERSE เป็นไฟล์นิ่งทั้งหมด ไม่มีเซิร์ฟเวอร์หลังบ้าน ไม่มีบัญชีผู้ใช้ และไม่ส่งข้อมูลโปรเจกต์ออกไปไหน ต้องการเพียงโฮสต์ที่เป็น **HTTPS** เพราะ Service Worker และการติดตั้งเป็นแอปทำงานเฉพาะบน HTTPS หรือ localhost

ออนไลน์อยู่ที่ https://chayanonmam.github.io/labverse/ (GitHub Pages ตั้งแต่ 2026-12-23) ยังไม่เคยวางบน Cloudflare Pages ตัวเลขของ LABVERSE ด้านล่างวัดจากโฟลเดอร์ `dist/`

## ข้อจำกัดของโฮสต์ (ตรวจเมื่อ 23 ธันวาคม 2026)

| | GitHub Pages | Cloudflare Pages แผนฟรี | LABVERSE 1.1.0 |
|---|---|---|---|
| ขนาดเว็บ | ไม่เกิน 1 GB | – | 6.5 MB |
| จำนวนไฟล์ | – | 20,000 (1,000 ถ้าลากวางในหน้าเว็บ) | 109 |
| ไฟล์ใหญ่สุด | 100 MiB ต่อไฟล์ใน Git | 25 MiB | 1.85 MB |
| ปริมาณส่งต่อเดือน | 100 GB (soft limit) | คำขอไฟล์นิ่งฟรีและไม่จำกัด | ครั้งแรกราว 2.8 MB ต่อคน |
| จำนวนครั้งที่ build | 10 ต่อชั่วโมง (soft limit ไม่นับเมื่อใช้ workflow ของตัวเอง) | 500 ต่อเดือน | – |

100 GB ต่อเดือนเท่ากับผู้ใช้ใหม่ราว 36,000 คน การเปิดครั้งต่อไปอ่านจากเครื่อง ส่งเฉพาะไฟล์ที่ใช้ตรวจรุ่นใหม่

ที่มา: [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), [GitHub large files](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github), [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/)

ตัวเลขเหล่านี้อ่านผ่านผลค้นหาที่จำกัดเฉพาะเว็บทางการ เพราะเปิดหน้าต้นทางโดยตรงไม่ได้ในวันที่ตรวจ ข้อจำกัดเปลี่ยนได้ เปิดลิงก์ตรวจอีกครั้งก่อนใช้จริง

## เลือกแบบไหน

**แนะนำ GitHub Pages** ถ้าเก็บซอร์สใน GitHub อยู่แล้ว เพราะไฟล์ `.github/workflows/pages.yml` ทดสอบ สร้าง และเผยแพร่ให้เอง ใช้ Cloudflare Pages เมื่อคาดว่าจะส่งข้อมูลเกิน 100 GB ต่อเดือน

GitHub Pages บนแผนฟรีใช้ได้กับที่เก็บสาธารณะ ซอร์สจึงเปิดให้คนอื่นอ่าน ถ้าไม่ต้องการ ให้อัปโหลด `dist/` ไปที่ Cloudflare Pages แทน

## GitHub Pages

1. ส่งโฟลเดอร์โครงการขึ้นที่เก็บใหม่ (`signing/` ถูกกันไว้ใน `.gitignore` แล้ว ห้ามส่งขึ้นไป)
2. เปิด Settings > Pages แล้วเลือก Source เป็น GitHub Actions
3. ส่งงานเข้า branch `main` ทุกครั้งที่ส่ง ระบบจะรันเทสต์ก่อน ถ้าไม่ผ่านจะไม่เผยแพร่

รันครั้งแรกเมื่อ 2026-12-23 เทสต์ สร้าง และเผยแพร่ผ่าน เว็บที่ได้ตรงกับ `dist/` ที่สร้างบน Windows ทุกไบต์ GitHub Pages ไม่อ่านไฟล์ `_headers` และตั้ง `Cache-Control: max-age=600` ให้ทุกไฟล์เอง LABVERSE จึงขอรายการรุ่นใหม่โดยไม่ใช้แคช

ก่อนส่งงานที่ใช้ชื่อหรืออีเมลจริงใน Git ให้ตั้งอีเมล noreply ของ GitHub เพราะอีเมลใน commit เปิดให้ทุกคนอ่าน

## Cloudflare Pages

1. สั่ง `npm run release`
2. สร้างโปรเจกต์ Pages แบบ Direct Upload แล้วลากโฟลเดอร์ `dist/` ลงไป (ชื่อเมนูอาจเปลี่ยน ดูจากลิงก์ Direct Upload ด้านบน)

ไฟล์ `_headers` สั่ง `no-transform` เฉพาะหน้าเว็บ เพื่อไม่ให้ Cloudflare แทรกสคริปต์ลงในหน้าเว็บ **อย่าเปิดฟีเจอร์ที่แก้ HTML** เช่น Web Analytics แบบแทรกอัตโนมัติ เพราะ LABVERSE ตรวจ hash ทุกไฟล์ก่อนอัปเดต ไฟล์ที่ถูกแก้จะทำให้การอัปเดตถูกปฏิเสธ

## ตรวจหลังวาง

```powershell
node tools/hosting-check.mjs dist https://ที่อยู่ของคุณ/
```

```powershell
node tests/e2e/live.mjs https://ที่อยู่ของคุณ/
```

สคริปต์แรกดึงทุกไฟล์มาเทียบกับ `dist/` ทีละไบต์ และตรวจชนิดไฟล์กับ HTTPS สคริปต์ที่สองเปิดเว็บในเบราว์เซอร์ใหม่ ดาวน์โหลดแล็บ คำนวณวงจร แล้วเปิดซ้ำโดยตัดเน็ต

## สิ่งที่ควรรู้

- ข้อมูลผู้ใช้ผูกกับที่อยู่เว็บ ถ้าย้ายโดเมน โปรเจกต์จะไม่ตามไป ให้ผู้ใช้สำรองข้อมูลจากหน้าตั้งค่าก่อน
- เว็บอื่นใต้ชื่อ `ผู้ใช้.github.io` เดียวกันใช้พื้นที่เก็บข้อมูลร่วมกัน LABVERSE ใส่ path ในชื่อแคชจึงไม่ชนกัน แต่การล้างข้อมูลของชื่อนั้นจะลบทั้งหมด
- LABVERSE ไม่ใช้บริการเสียเงินของทั้งสองราย เงื่อนไขการสมัครบัญชีให้ดูที่เว็บของผู้ให้บริการ
