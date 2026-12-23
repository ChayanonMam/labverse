// Builds the web app, copies it into the Android project and makes a signed APK in release/.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const win = process.platform === 'win32', run = (c, a, o = {}) => spawnSync(c, a, { stdio: 'inherit', shell: win, ...o }).status === 0, die = (m) => { console.error(m); process.exit(1); };
const { version } = JSON.parse(readFileSync('package.json', 'utf8')), kind = process.argv.includes('--debug') ? 'debug' : 'release', env = { ...process.env };
// jdk.dir in android/local.properties, a file that stays on this computer
const jdk = existsSync('android/local.properties') && /^jdk\.dir=(.+)$/m.exec(readFileSync('android/local.properties', 'utf8'))?.[1].trim().replace(/\\:/g, ':'); if (!env.JAVA_HOME && jdk) env.JAVA_HOME = jdk;
// a Gradle folder inside the project already holds every download this build needs, so it wins over a shared one
if (existsSync('.toolchain/gradle')) env.GRADLE_USER_HOME = resolve('.toolchain/gradle');
if (kind === 'release' && !existsSync('signing/keystore.properties')) die('signing/keystore.properties is missing: see docs/BUILD.md. Without the original key, phones refuse the update.');
if (!process.argv.includes('--no-web')) { if (!run('npx', ['tsc', '--noEmit']) || !run('node', ['tools/build.mjs'])) die('web build failed'); }
if (!run('npx', ['cap', 'sync', 'android'])) die('cap sync failed');
const task = kind === 'release' ? ':app:assembleRelease' : ':app:assembleDebug'; let ok = false;
// a flaky network must not end a long first build: what has been downloaded is kept, so trying again is cheap
for (let i = 0; i < 6 && !ok; i++) ok = run(win ? resolve('android/gradlew.bat') : './gradlew', [task, '--no-daemon', '--console=plain'], { cwd: 'android', env });
if (!ok) die('gradle build failed');
mkdirSync('release', { recursive: true }); const to = `release/LABVERSE-${version}${kind === 'debug' ? '-debug' : ''}.apk`; copyFileSync(`android/app/build/outputs/apk/${kind}/app-${kind}.apk`, to);
const sha = createHash('sha256').update(readFileSync(to)).digest('hex'); writeFileSync(`${to}.sha256`, `${sha}  LABVERSE-${version}.apk\n`); console.log(`\n${to}\nSHA-256 ${sha}`);
