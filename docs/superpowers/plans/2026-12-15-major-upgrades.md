# แผนอัปเกรด major — TypeScript 7, Vite 8, @vitejs/plugin-react 6

วันที่จัดทำ: 2026-12-15 · สถานะ: ยังไม่เริ่มแก้โค้ด
อ้างอิงสถานะ `main` ปัจจุบัน (`c2ca769`):

| แพ็กเกจ | ปัจจุบัน (resolved) | เป้าหมาย | เวอร์ชันล่าสุดบน npm (2026-12-15) |
|---|---|---|---|
| typescript | `^5.8.0` → 5.9.3 | **7.0.2** | 7.0.2 |
| vite | `^7.0.0` → 7.3.8 | **8.4.3** | 8.4.3 |
| @vitejs/plugin-react | `^5.0.0` → 5.2.0 | **6.3.1** | 6.3.1 |

เครื่องมือที่เกี่ยวข้อง (ไม่ต้องขยับในแผนนี้): vitest 5.1.2, typescript-eslint 8.74.0, eslint 10.16.0,
Node `engines >=22.23.5` (CI 22.23.5), pnpm CI 10.34.9, Python 3.12.16

## ข้อเท็จจริงที่กำหนดลำดับ

1. **plugin-react 6 ต้องใช้ Vite 8** (peer `vite ^8.0.0`, ตัด Vite 7 ทิ้ง) → Vite ต้องมาก่อน
2. **plugin-react 5 ยังใช้กับ Vite 8 ได้** ตามประกาศทางการของ Vite 8 → ระหว่างขั้นที่ 2 ยังไม่ต้องขยับ plugin
3. **vitest 5.1.2 รองรับ Vite 8 อยู่แล้ว** (peer `^6.4.0 || ^7.0.0 || ^8.0.0`) → ไม่ต้องอัป vitest
4. **TypeScript 7.0 ไม่มี compiler API ฝั่ง JS** แต่ typescript-eslint (ล่าสุด 8.76.0) ยังประกาศ peer
   `>=4.8.4 <6.1.0` และ import `typescript` เป็นไลบรารี → ติดตั้ง `typescript@7` ตรง ๆ จะได้ ERESOLVE
   หรือ ESLint หยุดด้วยข้อความ `typescript-eslint does not support TS 7.0.`
   (issue typescript-eslint #13196 / #10940 ยังเปิด; รอ TS 7.1 API + release ใหม่)
   วิธีที่ทีม TypeScript แนะนำสำหรับช่วงเปลี่ยนผ่านคือ **alias สองคอมไพเลอร์**
5. Node ที่ต้องการ: Vite 8 `^20.19.0 || >=22.12.0`, plugin-react 6 `^20.19.0 || >=22.12.0`,
   TS 7 `>=16.20.0` → `engines >=22.23.5` และ CI Node 22.23.5 ผ่านทุกตัว ไม่ต้องแก้ CI
6. Dependabot ถูกตั้ง `ignore` major ของ 3 แพ็กเกจนี้แล้ว (`.github/dependabot.yml`) →
   minor/patch ยังมาเอง ส่วน major ทั้งสามจะอัปผ่าน PR ที่ทำมือตามแผนนี้

## ลำดับการทำงาน

| ขั้น | งาน | branch | commit (ตัวอย่าง) | เหตุผลของลำดับ |
|---|---|---|---|---|
| 1 | TypeScript 5.9.3 → 7.0.2 (alias TS 6 API) | `chore/typescript-7` | `build(deps): upgrade typescript to 7.0.2` | ไม่ขึ้นกับ bundler; แยก error ฝั่งชนิดข้อมูลออกจาก error ฝั่ง build |
| 2 | Vite 7.3.8 → 8.4.3 | `chore/vite-8` | `build(deps): upgrade vite to 8.4.3` | plugin-react 6 บังคับ Vite 8; ยังใช้ plugin v5 ต่อได้ |
| 3 | @vitejs/plugin-react 5.2.0 → 6.3.1 | `chore/plugin-react-6` | `build(deps): upgrade @vitejs/plugin-react to 6.3.1` | ต้องมี Vite 8 ก่อน; เปลี่ยนแปลงน้อยสุด (ไม่ต้องแก้โค้ด) |

หลักการเดียวกับรอบก่อน: **หนึ่งงาน = หนึ่ง branch = หนึ่ง PR**, merge แบบ squash, ห้าม push ตรงเข้า `main`,
CI ต้องเขียวที่ head ของ PR ก่อน merge แล้วตรวจ CI บน `main` อีกครั้ง

## ลำดับชุดตรวจมาตรฐาน (ใช้ทุกขั้น)

รันจากบนลงล่าง — ข้อที่ถูกและเร็วที่สุดก่อน เพื่อให้รู้สาเหตุไว และไม่รัน E2E ที่แพงก่อน build จะผ่าน

| ลำดับ | คำสั่ง | ทำไมอยู่ตรงนี้ |
|---|---|---|
| 0 | `pnpm install` (แล้ว commit `pnpm-lock.yaml`) | ตรวจว่า peer resolution ผ่านโดยไม่ต้องใช้ `--legacy-peer-deps` / `--force` |
| 1 | `pnpm exec tsc --noEmit` | ถูกและเร็วสุด; เป็นด่านหลักของขั้นที่ 1 |
| 2 | `pnpm run lint` | พิสูจน์ว่า ESLint + typescript-eslint โหลดคอมไพเลอร์ที่ถูกตัว (alias) |
| 3 | `pnpm test` (vitest) | unit test เร็ว ไม่พึ่งเบราว์เซอร์ |
| 4 | `pnpm run test:server` (node --test) | ไม่ขึ้นกับ toolchain ที่อัป แต่เป็นชุดตรวจบังคับกัน regression |
| 5 | `pnpm run test:data` (Python) | ตรวจว่าข้อมูลไม่ถูกแตะ (ไม่ควรเปลี่ยน) |
| 6 | `pnpm exec vite build` | จับ config/transform error ของ bundler ก่อน E2E |
| 7 | `pnpm run test:e2e` (Playwright + axe, 9 เทสต์) | ตรวจหน้าเว็บจริงผ่าน dev server + proxy `/api` |
| 8 | push → เปิด PR → รอ CI (`check` Ubuntu + `windows`) | CI รันซ้ำทั้งชุด รวม `pnpm install --frozen-lockfile` และ E2E บน Ubuntu |
| 9 | squash merge → ตรวจ CI run บน `main` | ยืนยันว่า `main` เขียวหลัง merge |

> หมายเหตุขั้น 1: รัน `pnpm exec tsc -v` (ต้องได้ 7.0.2) และ `pnpm exec tsc6 -v` (ต้องได้ 6.0.2) ก่อนข้อ 1
> หมายเหตุ: `pnpm run build` = `tsc --noEmit && vite build` จึงครอบข้อ 1 + 6 อยู่แล้ว แต่ควรรันแยกเพื่อดู error ให้ชัด

---

## ขั้นที่ 1 — TypeScript 5.9.3 → 7.0.2

**สิ่งที่เปลี่ยนใน TS 7 ที่กระทบโปรเจกต์นี้**

| Breaking change | สถานะใน repo นี้ | ต้องทำอะไร |
|---|---|---|
| TS 7.0 ไม่มี compiler API ฝั่ง JS; typescript-eslint 8.x ต้องใช้ API ของ TS 6 (`>=4.8.4 <6.1.0`) | `eslint.config.js` ใช้ `typescript-eslint`; ไม่มีตัวอื่น import `typescript` (server/scripts เป็น `.mjs` ล้วน) | ใช้ alias สองตัวใน `devDependencies`:<br>`"typescript": "npm:@typescript/typescript6@^6.0.2"`<br>`"@typescript/native": "npm:typescript@^7.0.2"`<br>ผลลัพธ์: `tsc` = 7.0.2 (ใช้ใน build/CI), `tsc6` = 6.0.2 (API ให้ ESLint) |
| แพ็กเกจ `@typescript/typescript6` ล่าสุดคือ 6.0.2 และมี bin `tsc6` เท่านั้น; `typescript@7.0.2` มี bin `tsc` | — | ตรวจว่า `pnpm exec tsc -v` = 7.0.2 จริง (ไม่ชนกับ bin อื่น) และ `pnpm install` ไม่มี peer warning |
| option ที่ถูกลบใน 7.0: `baseUrl`, `moduleResolution: node/node10/classic`, `target: es5`, `module: amd/umd/system/none`, `downlevelIteration`, `esModuleInterop: false`, `allowSyntheticDefaultImports: false`, `alwaysStrict: false`, `outFile` | `tsconfig.json` ใช้ `target ES2022`, `module ESNext`, `moduleResolution bundler`, `strict`, `jsx react-jsx`, `noEmit`, `isolatedModules`, `skipLibCheck`, `resolveJsonModule`, `types: ["vite/client"]` → **ไม่มี option ใดที่ถูกลบ** | ไม่ต้องแก้ `tsconfig.json` |
| default ใหม่: `types: []` | ตั้ง `"types": ["vite/client"]` ไว้ชัดเจนแล้ว | ไม่กระทบ (อย่าลบ `types` ออก) |
| default ใหม่: `strict: true`, `module: esnext` | ตั้งไว้อยู่แล้วทั้งคู่ | ไม่กระทบ |
| default ใหม่: `noUncheckedSideEffectImports: true` | มี side-effect import: `src/main.tsx` → `./styles.css` และ `@fontsource/sarabun/{300,400,500,600,700}.css` | ต้องยืนยันว่า `vite/client` (ยังอยู่ใน `types`) ประกาศ `*.css` ให้ → ถ้าเจอ TS2307 ให้เพิ่ม `src/vite-env.d.ts` ที่มี `declare module '*.css';` (หรือ `/// <reference types="vite/client" />`) |
| default ใหม่: `rootDir: "./"`, `libReplacement: false`, `stableTypeOrdering: true` | ไม่มี `outDir`, `noEmit: true`, ไม่มี path alias | ไม่กระทบ |
| `module Foo {}` → ต้องเป็น `namespace Foo {}`; import assertion `assert { type: 'json' }` → `with` | ค้นทั้ง repo แล้วไม่มีทั้งสองแบบ | ไม่กระทบ |
| TS 7 ไม่มี `tsserver` ในแพ็กเกจ npm — IDE ต้องใช้ native language server | ไม่กระทบ CI/build | บันทึกใน README ให้นักพัฒนารู้ (ใช้ส่วนขยาย/เอดิเตอร์ที่รองรับ TS 7) |

**ไฟล์ที่คาดว่าจะเปลี่ยน:** `package.json`, `pnpm-lock.yaml`, `README.md` และ `src/vite-env.d.ts` (เฉพาะถ้า tsc ฟ้อง side-effect import) — `src/**/*.ts(x)` เฉพาะจุดที่ tsc 7 ฟ้อง error ใหม่

**ขั้นตอน**
- [ ] สร้าง branch `chore/typescript-7` จาก `main` ล่าสุด
- [ ] แก้ `devDependencies` ตาม alias ข้างบน แล้ว `pnpm install`
- [ ] ตรวจ `pnpm exec tsc -v` = 7.0.2, `pnpm exec tsc6 -v` = 6.0.2, ไม่มี peer warning
- [ ] `pnpm exec tsc --noEmit` → แก้ error ที่เกิดในโค้ด (ห้ามลด `strict` หรือปิด option เพื่อผ่าน)
- [ ] `pnpm run lint` → ต้องผ่าน (พิสูจน์ว่า typescript-eslint ทำงานกับ API 6)
- [ ] รันชุดตรวจข้อ 3–9 ให้ครบ
- [ ] อัปเดต README: ระบุ TS 7 + เหตุผลของ alias และเงื่อนไขที่จะยุบ alias
      (เมื่อ typescript-eslint รองรับ TS 7 — ติดตาม issue #13196 / #10940)

**เกณฑ์ผ่าน:** CI เขียวทั้ง `check` และ `windows`; lockfile มี `typescript` ผูกกับ `@typescript/typescript6@6.0.2` และ `@typescript/native` ผูกกับ `typescript@7.0.2`; `tsc --noEmit` ผ่านโดยไม่ผ่อนกฎ
**ถ้าติดปัญหา:** ถ้า pnpm ยังเตือน peer `typescript` ของ typescript-eslint ให้เพิ่ม `pnpm.overrides` ให้ transitive ชี้ไป `$typescript` — ห้ามใช้ `--legacy-peer-deps`
**ถอยกลับ:** revert commit เดียว (package.json + lockfile กลับเป็น 5.9.3; ไม่มีโค้ดแอปเปลี่ยน)

---

## ขั้นที่ 2 — Vite 7.3.8 → 8.4.3

**สิ่งที่เปลี่ยนใน Vite 8 ที่กระทบโปรเจกต์นี้**

| Breaking change | สถานะใน repo นี้ | ต้องทำอะไร |
|---|---|---|
| เอนจิน: Node `^20.19.0 || >=22.12.0` | `engines.node >=22.23.5`, CI 22.23.5 | ไม่ต้องแก้ |
| บันเดิลล์เปลี่ยนจาก Rollup → **Rolldown**, dep optimizer esbuild → Rolldown, transform/minify JS → **Oxc**, minify CSS → **Lightning CSS** | `vite.config.ts` ใช้แค่ `plugins`, `server.port`, `server.proxy`, `test.exclude` | ไม่ต้องแก้ config; ตรวจว่า build ไม่มีคำเตือน option ที่เลิกใช้ |
| คีย์ config ที่เปลี่ยนชื่อ/เลิกใช้: `build.rollupOptions`→`rolldownOptions`, `worker.rollupOptions`→`worker.rolldownOptions`, `optimizeDeps.esbuildOptions`→`rolldownOptions`, top-level `esbuild`→`oxc`, `transformWithEsbuild`→`transformWithOxc`, `output.manualChunks` แบบ object ถูกตัด | ค้น repo (ยกเว้น lockfile) แล้ว **ไม่มีการใช้คีย์เหล่านี้เลย** | ไม่ต้องแก้; อย่าเพิ่มคีย์เก่าในอนาคต |
| esbuild ไม่อยู่ใน dependency แล้ว (เป็น optional peer); `build.minify: 'esbuild'` ต้องติดตั้ง esbuild เอง | ไม่ได้ตั้ง `build.minify` (ใช้ค่า default) | ไม่ต้องทำ |
| ค่า default `build.target` สูงขึ้น: Chrome/Edge 107→111, Firefox 104→114, Safari 16.0→16.4 | ไม่ได้ตั้ง `build.target` ใน config | **จุดตัดสินใจ:** ยืนยันก่อนเริ่มว่าเครื่องในโรงพยาบาลใช้เบราว์เซอร์รุ่นไหน ถ้ามีรุ่นเก่ากว่าฐานนี้ ให้ตั้ง `build.target` ชัดเจนพร้อมเหตุผล ถ้าไม่มี ใช้ค่า default |
| `server.fs.strict` default ยังเป็น `true`; `'extended'` เป็นตัวเลือกใหม่ (opt-in) | ไม่ได้ตั้ง `server.fs` | คงค่า default; **ห้ามเปิด `'extended'`** จนกว่า plugin-react จะเป็น 6.3.1 ขึ้นไป (ดูขั้นที่ 3) |
| `vite.config.ts` ใช้ `process.env.VITE_API_TARGET` (config ยังรันบน Node) | E2E อาศัย proxy นี้ชี้ไป API 8788 | ไม่ต้องแก้; E2E จะจับได้ถ้า proxy พัง |
| Playwright `webServer.command` = `node node_modules/vite/bin/vite.js` | `vite@8.4.3` ยังมี `bin/vite.js` (`bin: { vite: "bin/vite.js" }`) | ไม่ต้องแก้ |
| รูปแบบไฟล์ใน `dist/` (hash/ขนาด/การแบ่ง chunk) อาจเปลี่ยน | `server/static.mjs` เสิร์ฟไฟล์ใดก็ได้ใน `dist/` และตั้ง immutable ให้ `assets/*` | ไม่มีสมมติฐานเรื่องชื่อไฟล์; ตรวจ build ผ่านและหน้าเว็บโหลดได้ |
| vitest ต้องรองรับ Vite 8 | vitest 5.1.2 peer ครอบ `^8.0.0` | ไม่ต้องอัป vitest |

**ไฟล์ที่คาดว่าจะเปลี่ยน:** `package.json`, `pnpm-lock.yaml` (คาดว่า `vite.config.ts` ไม่ต้องแก้)

**ขั้นตอน**
- [ ] สร้าง branch `chore/vite-8` จาก `main` (ต้องมีขั้นที่ 1 merge แล้ว)
- [ ] แก้ `"vite": "^8.4.3"` แล้ว `pnpm install`
- [ ] ตรวจ `pnpm exec vite --version` = 8.4.3 และไม่มี peer warning
- [ ] ตรวจว่า `pnpm why vite` เหลือ Vite ตัวเดียว (ไม่ให้ vitest ได้ Vite ซ้ำอีกเวอร์ชัน)
- [ ] รันชุดตรวจข้อ 1–9 ครบ (ข้อ 3 `pnpm test` สำคัญเป็นพิเศษ: พิสูจน์ vitest ทำงานกับ Vite 8)
- [ ] อ่าน output ของ `vite build`: ต้องไม่มีคำเตือนเลิกใช้คีย์ config และมีไฟล์ `dist/index.html` + `dist/assets/*`
- [ ] ตรวจด้วยตาหน้าเว็บ (CSS ถูก minify ด้วย Lightning CSS แล้ว): หน้าแดชบอร์ด/กรอกข้อมูล/รายงาน ฟอนต์ Sarabun และเลย์เอาต์ยังถูกต้อง (E2E ไม่ได้ตรวจภาพ)
- [ ] ทางเลือกเสริม: ทดสอบโหมด production — `pnpm build` แล้วรัน `DB_PATH=:memory: PORT=8790 pnpm server` เปิด `http://127.0.0.1:8790` (ห้ามชี้ DB จริง)

**เกณฑ์ผ่าน:** CI เขียวทั้งสอง job; E2E 9/9 (รวม axe 2 จุด); build ไม่มีคำเตือน; หน้าเว็บแสดงผลถูกต้อง
**ถอยกลับ:** revert commit เดียว (Vite กลับเป็น 7.3.8 + lockfile เดิม)

---

## ขั้นที่ 3 — @vitejs/plugin-react 5.2.0 → 6.3.1

**สิ่งที่เปลี่ยนใน plugin-react 6 ที่กระทบโปรเจกต์นี้**

| Breaking change | สถานะใน repo นี้ | ต้องทำอะไร |
|---|---|---|
| ตัด Vite 7 และต่ำกว่า (peer `vite ^8.0.0`) | ต้อง merge ขั้นที่ 2 ก่อน | อัปหลัง Vite 8 เท่านั้น |
| **ตัด Babel ออกทั้งหมด**: ตัวเลือก `babel`, ชนิด `BabelOptions`, `ReactBabelOptions`, `ViteReactPluginApi` ถูกเลิก; Babel ไม่ใช่ dependency ของปลั๊กอินอีก; ถ้าต้องใช้ Babel ให้ใช้ `@rolldown/plugin-babel` แยก | `vite.config.ts` เรียก `react()` **โดยไม่มี option** | ไม่ต้องแก้โค้ด; ห้ามส่ง `babel` option ในอนาคต |
| React Refresh transform ย้ายไปทำด้วย Oxc ใน Vite 8; `jsxRuntime` default = automatic | `tsconfig.json` ตั้ง `jsx: "react-jsx"`; ไม่ได้ตั้ง `jsxRuntime` | ไม่ต้องแก้ |
| peer เสริม `oxc-transform-react`, `@rolldown/plugin-babel`, `babel-plugin-react-compiler` เป็น optional | ไม่ได้ใช้ React Compiler | ไม่ต้องติดตั้ง |
| `reactCompilerPreset` เปลี่ยนชนิดพารามิเตอร์ (6.0.2) | ไม่ได้ใช้ | ไม่กระทบ |
| **ต้องใช้ 6.3.1 ไม่ใช่ 6.3.0**: 6.3.1 แก้บั๊กที่ Vite 8.4 (เมื่อ `server.fs.strict: 'extended'`) ปฏิเสธ `/@react-refresh` ทำให้ HMR พัง (Dependabot PR เดิมเคยเสนอ 6.3.0 — ล้าสมัย) | — | ตั้ง `"@vitejs/plugin-react": "^6.3.1"` |
| Babel ถูกถอดออกจาก dependency tree | — | lockfile จะเล็กลง; ตรวจว่า `@babel/*` ที่เคยมาจากปลั๊กอินหายไป ไม่ใช่ dependency ของแอป |

**ไฟล์ที่คาดว่าจะเปลี่ยน:** `package.json`, `pnpm-lock.yaml` (คาดว่า `vite.config.ts` ไม่ต้องแก้)

**ขั้นตอน**
- [ ] สร้าง branch `chore/plugin-react-6` จาก `main` (หลัง merge ขั้นที่ 2)
- [ ] แก้ `"@vitejs/plugin-react": "^6.3.1"` แล้ว `pnpm install`
- [ ] ตรวจ `pnpm why @vitejs/plugin-react` = 6.3.1 และ peer เป็น Vite 8.4.3; ไม่มี peer warning
- [ ] รันชุดตรวจข้อ 1–9 ครบ
- [ ] ตรวจด้วยมือในโหมด dev (`pnpm dev`): หน้าเว็บโหลดปกติ, คอนโซลไม่มีข้อความ `can't detect preamble` / error ของ `@react-refresh`, แก้ไฟล์ `.tsx` แล้วหน้าเว็บ hot-update โดยไม่ reload ทั้งหน้า — E2E ตรวจแค่การโหลดหน้า ไม่ได้ตรวจ HMR
- [ ] อัปเดต README ถ้ามีระบุรายละเอียดปลั๊กอิน/Babel (ปัจจุบันไม่ได้ระบุ)

**เกณฑ์ผ่าน:** CI เขียวทั้งสอง job; E2E 9/9; dev HMR ทำงาน
**ถอยกลับ:** revert commit เดียว (กลับเป็น 5.2.0 + lockfile เดิม; ใช้กับ Vite 8 ได้)

---

## สรุปไฟล์และผลกระทบ

| ขั้น | ไฟล์ที่แก้ | โค้ดแอป (`src/`) ต้องแก้ไหม |
|---|---|---|
| 1 TypeScript 7 | `package.json`, `pnpm-lock.yaml`, `README.md`, อาจมี `src/vite-env.d.ts` | มีเฉพาะจุดที่ tsc 7 ฟ้อง error ใหม่ (คาดว่าน้อยหรือไม่ต้องเลย) |
| 2 Vite 8 | `package.json`, `pnpm-lock.yaml` | ไม่ต้อง (คาดว่า `vite.config.ts` ก็ไม่ต้อง) |
| 3 plugin-react 6 | `package.json`, `pnpm-lock.yaml` | ไม่ต้อง |

**ไม่ต้องแก้ในทุกขั้น:** `.github/workflows/ci.yml` (Node 22.23.5 / pnpm 10.34.9 / Python 3.12.16 ผ่านข้อกำหนดของทั้งสาม major),
`.github/dependabot.yml` (ignore major สามตัวนี้อยู่แล้ว), `server/**`, `scripts/**`, ข้อมูล `src/data/*.json`

## จุดที่ต้องยืนยัน/ตัดสินใจก่อนลงมือ

1. **เบราว์เซอร์ของโรงพยาบาล** สำหรับ `build.target` default ใหม่ของ Vite 8 (Chrome 111 / Safari 16.4) — ถ้ามีเครื่องเก่ากว่าต้อง pin target
2. **ยอมรับ alias สองคอมไพเลอร์ในขั้นที่ 1 หรือไม่** — ทางเลือกคือรอ typescript-eslint รองรับ TS 7 ซึ่งยังไม่มีกำหนด (ต้องรอ TS 7.1 API) แนะนำให้ใช้ alias และจดเงื่อนไขยุบไว้ใน README
3. **ตรวจด้วยตา 2 จุดที่ E2E ไม่ครอบ:** CSS หลัง Lightning CSS (ขั้น 2) และ Fast Refresh ใน dev (ขั้น 3)

## แหล่งอ้างอิง

- ประกาศ TypeScript 7.0 — https://devblogs.microsoft.com/typescript/announcing-typescript-7.0/
- typescript-eslint dependency versions (`>=4.8.4 <6.1.0`) — https://typescript-eslint.io/users/dependency-versions/
- issue รองรับ TS 7 — https://github.com/typescript-eslint/typescript-eslint/issues/13196
- คู่มือย้าย Vite 7 → 8 — https://v8.vite.dev/guide/migration
- ประกาศ Vite 8.4 (`server.fs.strict: 'extended'`) — https://v8.vite.dev/blog/announcing-vite8-4
- ประกาศ plugin-react 6.0.0 — https://github.com/vitejs/vite-plugin-react/releases/tag/plugin-react%406.0.0
- changelog plugin-react 6.3.1 — https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/CHANGELOG.md
