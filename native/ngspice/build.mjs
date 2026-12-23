// Builds src/labs/electronics/engine/wasm/labspice.{mjs,wasm} from the ngspice 47 sources.
//   node native/ngspice/build.mjs
// Needs: .toolchain/emsdk (Emscripten 4.0.23), CMake >= 3.22 and Ninja.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const tc = join(root, '.toolchain');
const ng = join(tc, 'ngspice');
const TARBALL = join(tc, 'react-native-ngspice-0.0.1.tgz');
const SHA512 = '61c1f3d5473587c544a1c7062b64e5aead78e85a2f80d1f4ef75ef0c2b723d81cd34c491cd462d4420dc9fb340e29b6b98caf856cc0f3fa02eab383de27ca9ce';

// 1. Source tree. The npm package ships the complete ngspice 47 distribution with
//    XSPICE code models already translated to C, so no host C compiler is needed.
if (!existsSync(TARBALL)) execFileSync('npm', ['pack', 'react-native-ngspice@0.0.1', '--silent'], { cwd: tc, shell: true, stdio: 'inherit' });
const sum = createHash('sha512').update(readFileSync(TARBALL)).digest('hex');
if (sum !== SHA512) throw new Error('ngspice source tarball does not match the pinned hash');
if (!existsSync(join(ng, 'vendor'))) {
  mkdirSync(ng, { recursive: true });
  execFileSync('tar', ['xzf', '../react-native-ngspice-0.0.1.tgz', '--strip-components=1'], { cwd: ng, stdio: 'inherit' });
}

// 2. Patches. Idempotent text replacements; each must match exactly once.
const src = join(ng, 'vendor/ngspice/src');
function patch(file, from, to) {
  const p = join(src, file);
  const s = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  if (s.includes(to)) return;
  if (s.split(from).length !== 2) throw new Error(`patch does not apply once: ${file}`);
  writeFileSync(p, s.replace(from, () => to));
}
// sampling, breakpoint and pause hook after every accepted time point
patch('spicelib/analysis/dctran.c', '    if(SPfrontEnd->IFpauseTest()) {\n', '    if(labspice_accept(ckt) || SPfrontEnd->IFpauseTest()) {\n');
patch('spicelib/analysis/dctran.c', '#include "ngspice/cktdefs.h"\n', '#include "ngspice/cktdefs.h"\nextern int labspice_accept(CKTcircuit *ckt); /* LABVERSE */\n');
// no progress strings and no plot vectors while the live bench is running: nobody reads them
patch('spicelib/analysis/dctran.c', '#ifdef HAS_PROGREP\n    if (ckt->CKTtime == 0.)', '#ifdef LAB_PROGREP\n    if (ckt->CKTtime == 0.)');
patch('spicelib/analysis/dctran.c', '        CKTdump(ckt, ckt->CKTtime, job->TRANplot);\n    }\n#ifdef XSPICE', '        if (!labspice_live) CKTdump(ckt, ckt->CKTtime, job->TRANplot);\n    }\n#ifdef XSPICE');
patch('spicelib/analysis/dctran.c', 'extern int labspice_accept(CKTcircuit *ckt); /* LABVERSE */\n', 'extern int labspice_accept(CKTcircuit *ckt); /* LABVERSE */\nextern int labspice_live;\n');
// a debugging variable was looked up by name for every code model in every Newton iteration
patch('xspice/mif/mifload.c', 'cp_getvar("noisyxspice", CP_BOOL, NULL, 0)', '0 /* LABVERSE: noisyxspice */');
patch('xspice/evt/evtload.c', 'cp_getvar("noisyxspice", CP_BOOL, NULL, 0)', '0 /* LABVERSE: noisyxspice */');
// B sources: keep value and derivatives while the controlling voltages stay within 1 uV of the last
// evaluation. The stored linearisation is still exact to first order, so the solution does not change.
patch('spicelib/devices/asrc/asrcset.c', 'TMALLOC(double, here->ASRCtree->numVars + 1);', 'TMALLOC(double, 3 * here->ASRCtree->numVars + 4); /* LABVERSE: AC values, then the cache */');
patch('spicelib/devices/asrc/asrcdefs.h', 'extern double *asrc_vals', 'extern int asrc_eval(ASRCinstance *here, double gmin, double *rhs, int store); /* LABVERSE */\nextern double *asrc_vals');
patch('spicelib/devices/asrc/asrcload.c', '\nint\nASRCload(GENmodel *inModel, CKTcircuit *ckt)\n', `
/* LABVERSE: cached evaluation. Layout after the AC values: state, gmin, value, vals[n], derivs[n] */
#include "ngspice/inpptree.h"
static int asrc_timed(INPparseNode *p)
{
    if (!p || p->type == PT_CONSTANT || p->type == PT_VAR || p->type == PT_PLACEHOLDER) return 0;
    if (p->type == PT_TIME || p->type == PT_TEMPERATURE || p->type == PT_FREQUENCY) return 1;
    return asrc_timed(p->left) || (p->type != PT_FUNCTION && asrc_timed(p->right));
}
int asrc_eval(ASRCinstance *here, double gmin, double *rhs, int store)
{
    int i, n = here->ASRCtree->numVars;
    double *c = here->ASRCacValues + n + 1, *v = c + 3, *d = v + n;
    if (c[0] == 0.0) c[0] = asrc_timed(((INPparseTree *) here->ASRCtree)->tree) ? -1.0 : 1.0;
    if (c[0] == 2.0 && c[1] == gmin) {
        for (i = 0; i < n; i++) if (!(fabs(asrc_vals[i] - v[i]) <= 1e-6)) break;
        if (i == n) {
            *rhs = c[2];
            for (i = 0; i < n; i++) *rhs += d[i] * (asrc_vals[i] - v[i]);
            /* the convergence test compares values at the actual voltages, not at the stored ones */
            if (store) { here->ASRCprev_value = *rhs; *rhs = c[2]; memcpy(asrc_vals, v, (size_t) n * sizeof(double)); }
            memcpy(asrc_derivs, d, (size_t) n * sizeof(double));
            return OK;
        }
    }
    i = here->ASRCtree->IFeval(here->ASRCtree, gmin, rhs, asrc_vals, asrc_derivs);
    if (store) here->ASRCprev_value = *rhs;
    if (i == OK && c[0] > 0.0) {
        c[0] = 2.0; c[1] = gmin; c[2] = *rhs;
        memcpy(v, asrc_vals, (size_t) n * sizeof(double)); memcpy(d, asrc_derivs, (size_t) n * sizeof(double));
    }
    return i;
}

int
ASRCload(GENmodel *inModel, CKTcircuit *ckt)
`);
patch('spicelib/devices/asrc/asrcload.c', 'if (here->ASRCtree->IFeval(here->ASRCtree, ckt->CKTgmin, &rhs, asrc_vals, asrc_derivs) != OK) {', 'if (asrc_eval(here, ckt->CKTgmin, &rhs, 1) != OK) {');
patch('spicelib/devices/asrc/asrcload.c', '            here->ASRCprev_value = rhs;\n', '            /* LABVERSE: ASRCprev_value is set in asrc_eval */\n');
patch('spicelib/devices/asrc/asrcconv.c', 'if (here->ASRCtree->IFeval(here->ASRCtree, ckt->CKTgmin, &rhs,\n                                       asrc_vals, asrc_derivs) != OK)', 'if (asrc_eval(here, ckt->CKTgmin, &rhs, 0) != OK)');
// Newton on a current-limited output (tanh) can jump between two far-away points for ever. From the sixth
// iteration of a live time step on, no node moves more than `lim` volts per iteration. Convergence is still
// decided on the full step, before this limit is applied.
patch('maths/ni/niiter.c', '        if (ckt->CKTmode & MODEINITFLOAT) {\n            if ((ckt->CKTmode & MODEDC)', `        { /* LABVERSE: step limit */
            extern int labspice_live;
            if (labspice_live && ckt->CKTnoncon && iterno > 5) {
                CKTnode *nd;
                double lim = iterno < 16 ? 1.0 : iterno < 32 ? 0.4 : 0.15, dv;
                for (nd = ckt->CKTnodes->next; nd; nd = nd->next)
                    if (nd->type == SP_VOLTAGE) {
                        dv = ckt->CKTrhs[nd->number] - ckt->CKTrhsOld[nd->number];
                        if (dv > lim) ckt->CKTrhs[nd->number] = ckt->CKTrhsOld[nd->number] + lim;
                        else if (dv < -lim) ckt->CKTrhs[nd->number] = ckt->CKTrhsOld[nd->number] - lim;
                    }
            }
        }
        if (ckt->CKTmode & MODEINITFLOAT) {
            if ((ckt->CKTmode & MODEDC)`);
// "external" sources are evaluated in C instead of through a callback
// .options stores whole numbers in a 32-bit int, so rshunt=1e12 would silently become 2.1e9. Read the option in kilo-ohms.
patch('spicelib/analysis/cktsopt.c', 'gshunt = 1.0 / val->rValue;', 'gshunt = 1.0e-3 / val->rValue; /* LABVERSE: option is in kilo-ohms */');
patch('spicelib/devices/vsrc/vsrcload.c', 'extern double getvsrcval(double, char*);', 'extern double getvsrcval_lab(double, char*);\n#define getvsrcval getvsrcval_lab /* LABVERSE */');

// ".save none" of the endless transient run is remembered for the life of the process; later AC runs would keep one point only
patch('frontend/outitf.c', '        numsaves = ft_getSaves(&saves);\n', '        savenone = FALSE; /* LABVERSE */\n        numsaves = ft_getSaves(&saves);\n');

// 3. Leave out transistor models for IC processes: a teaching bench uses discrete parts.
const DROP = {
  bsim1: 'bsim1', bsim2: 'bsim2', bsim3: 'bsim3', bsim3v0: 'bsim3v0', bsim3v1: 'bsim3v1', bsim3v32: 'bsim3v32', bsimsoi: 'b4soi',
  bsim4: 'bsim4', bsim4v5: 'bsim4v5', bsim4v6: 'bsim4v6', bsim4v7: 'bsim4v7', bsim3soi_pd: 'b3soipd', bsim3soi_fd: 'b3soifd', bsim3soi_dd: 'b3soidd',
  hisim2: 'hsm2', hisimhv1: 'hsmhv', hisimhv2: 'hsmhv2', hicum2: 'hicum', soi3: 'soi3', vbic: 'vbic', hfet1: 'hfeta', hfet2: 'hfet2', mesa: 'mesa',
};
{
  const p = join(src, 'spicelib/devices/dev.c');
  let s = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  for (const [dir, fn] of Object.entries(DROP)) {
    s = s.replace(new RegExp(`^#include "${dir}/.*\\n`, 'm'), '').replace(new RegExp(`^ *get_${fn}_info,\\n`, 'm'), '');
  }
  writeFileSync(p, s);
}
// 4. The XSPICE "table" models are GPL-2.0-or-later: not linked. "tlines" is not needed.
{
  const p = join(src, 'xspice/icm/embedded_models.c');
  let s = readFileSync(p, 'utf8');
  for (const m of ['table2D', 'table3D', 'mlin', 'tline', 'cpline', 'cpmline', 'msopen', 'cpmlin']) {
    s = s.replace(new RegExp(`^extern SPICEdev \\w*${m}_info;\\r?\\n`, 'm'), '').replace(new RegExp(`,&\\w*${m}_info(?=[,}])`), '').replace(`,"${m}"`, '');
  }
  writeFileSync(p, s);
}
const skip = [...Object.keys(DROP).map((d) => `src/spicelib/devices/${d}/`), 'src/xspice/icm/table/', 'src/xspice/icm/tlines/', 'src/xspice/tlines/'];
const list = JSON.parse(readFileSync(join(ng, 'cmake/ngspice-sources.json'), 'utf8')).filter((f) => !skip.some((d) => f.startsWith(d)));
writeFileSync(join(ng, 'lab-sources.txt'), list.join('\n') + '\n');
console.log(`${list.length} ngspice source files`);

// 5. Compile.
const em = join(tc, 'emsdk/upstream/emscripten');
const nodeDir = readdirSync(join(tc, 'emsdk/node'))[0];
const pyRoot = join(tc, 'emsdk/python');
const env = { ...process.env, EM_CONFIG: join(tc, 'emsdk/.emscripten'), EMSDK_NODE: join(tc, 'emsdk/node', nodeDir, 'bin/node.exe') };
if (existsSync(pyRoot)) env.EMSDK_PYTHON = join(pyRoot, readdirSync(pyRoot)[0], 'python.exe');
if (!existsSync(env.EMSDK_NODE)) delete env.EMSDK_NODE;
const sdkCmake = join(process.env.ANDROID_HOME ?? '', 'cmake/3.22.1/bin');
const cmake = process.env.CMAKE ?? (existsSync(join(sdkCmake, 'cmake.exe')) ? join(sdkCmake, 'cmake.exe') : 'cmake');
const ninja = process.env.NINJA ?? (existsSync(join(sdkCmake, 'ninja.exe')) ? join(sdkCmake, 'ninja.exe') : 'ninja');
const out = join(tc, 'build-ngspice');
const fwd = (p) => p.replaceAll('\\', '/');
const run = (c, a) => execFileSync(c, a, { stdio: 'inherit', env });
run(cmake, ['-S', here, '-B', out, '-G', 'Ninja', `-DCMAKE_MAKE_PROGRAM=${fwd(ninja)}`, '-DCMAKE_BUILD_TYPE=Release',
  `-DCMAKE_TOOLCHAIN_FILE=${fwd(join(em, 'cmake/Modules/Platform/Emscripten.cmake'))}`, `-DNG_ROOT=${fwd(ng)}`, `-DLAB_PROFILE=${process.env.PROFILE ? 'ON' : 'OFF'}`]);
run(cmake, ['--build', out, '--parallel', process.env.JOBS ?? '6']);
const dest = process.env.PROFILE ? join(tc, 'prof') : join(root, 'src/labs/electronics/engine/wasm');
mkdirSync(dest, { recursive: true });
for (const f of ['labspice.mjs', 'labspice.wasm']) cpSync(join(out, f), join(dest, f));
console.log(`engine written to ${dest}`);
