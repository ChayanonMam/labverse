/* LABVERSE binding for ngspice 47 (single-threaded WebAssembly build).
 *
 * The lab drives one never-ending transient analysis. JavaScript asks for it to
 * be advanced to a time, reads samples from a ring buffer, and changes source
 * parameters while it is paused. Nothing here invents values: every sample is a
 * solution vector accepted by ngspice's own transient loop (see the hook added
 * to dctran.c by build.mjs).
 */
#include "ngspice/ngspice.h"
#include "ngspice/cktdefs.h"
#include "ngspice/trandefs.h"
#include "ngspice/ftedefs.h"
#include "ngspice/sharedspice.h"
#include "ngspice/evt.h"
#include "ngspice/evtudn.h"
#include "ngspice/mifproto.h"
#include "ngspice/mifdefs.h"
#include "ngspice/cmtypes.h"
#include <emscripten.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

extern bool ft_intrpt;
extern void ngspice_register_builtins(void);

#define MAX_SRC 96
#define MAX_PROBE 8           /* full waveforms: scope channels, speaker */
#define RING (1 << 18)
#define MAX_MON 320           /* running statistics of a node pair */
#define MON_FIELDS 11
#define LOGCAP (1 << 16)

enum { W_DC, W_SINE, W_SQUARE, W_TRI, W_NOISE, W_PWM };

typedef struct {
    int on, kind;
    double offset, amp;   /* volts, amp is the peak value */
    double freq, phase;   /* phase in cycles at t0 */
    double t0;
    double duty;          /* 0..1: high part of a square, rising part of a ramp */
    double rise;          /* 0-100 % edge time of a square, seconds */
    double next;          /* next breakpoint already requested */
    double lim, clamp;    /* current limit in A (0 = none) and the voltage it allows */
    double t_lim;         /* time the regulator last acted */
    int branch;           /* index of the source's branch current */
} Src;

static Src src[MAX_SRC];
static int probe[MAX_PROBE];
static int nprobe;
static double ring_t[RING];
static float ring_v[MAX_PROBE * RING];
static unsigned ring_n;          /* total samples written, wraps naturally */
typedef struct { int a, b; double thr, hyst, prev; int high; } Mon;
static Mon mon[MAX_MON];
/* comparator and logic inputs: time steps shrink when one is about to cross its threshold */
typedef struct { int a, b; double thr, prev, tlast; } Cross;
#define MAX_CROSS 256
#define LIM_TAU 20e-6             /* response of the supply's current limiter */
static Cross cross[MAX_CROSS];
static int ncross;
/* per monitor: T, int v, int v^2, int |v|, min, max, time above thr, rising edges, t first edge, t last edge, last v */
static double mon_out[MAX_MON * MON_FIELDS];
static int nmon;
int labspice_live;               /* 1: skip ngspice's own plot storage */
static double target, last_t;
static double step_stop;          /* accepted steps at which a slice ends, whatever the time */
static double steps;
static char logbuf[LOGCAP];
static int loglen, failed;

static double frac(double x) { return x - floor(x); }

static double hash_noise(int id, double n)
{
    double s = sin(n * 12.9898 + id * 78.233) * 43758.5453;
    return 2.0 * frac(s) - 1.0;
}

static double edge_width(const Src *s)
{
    double w = s->rise;
    if (s->freq > 0) {
        double lim = 0.2 * fmin(s->duty, 1.0 - s->duty) / s->freq;
        if (w > lim) w = lim;
    }
    return w > 1e-12 ? w : 1e-12;
}

static double wave(int id, double t)
{
    const Src *s = &src[id];
    double p, w, x;
    if (!s->on) return 0.0;
    if (s->lim > 0 && fabs(s->offset) > s->clamp) return s->offset < 0 ? -s->clamp : s->clamp;
    if (s->kind == W_DC || s->freq <= 0) return s->offset;
    p = s->phase + s->freq * (t - s->t0);
    switch (s->kind) {
    case W_SINE:
        return s->offset + s->amp * sin(2.0 * M_PI * frac(p));
    case W_SQUARE:
        /* rising edge starts at phase 0, falling edge at phase = duty */
        x = frac(p);
        w = edge_width(s) * s->freq;
        if (x < w) return s->offset + s->amp * (2.0 * x / w - 1.0);
        if (x < s->duty) return s->offset + s->amp;
        if (x < s->duty + w) return s->offset + s->amp * (1.0 - 2.0 * (x - s->duty) / w);
        return s->offset - s->amp;
    case W_TRI: {
        /* starts at 0 going up like a sine; duty is the rising share */
        double up = s->duty;
        x = frac(p + up / 2.0);
        if (x < up) return s->offset + s->amp * (2.0 * x / up - 1.0);
        return s->offset + s->amp * (1.0 - 2.0 * (x - up) / (1.0 - up));
    }
    case W_NOISE: {
        double n = floor(p), f = p - n;
        double a = hash_noise(id, n), b = hash_noise(id, n + 1);
        return s->offset + s->amp * (a + (b - a) * f);
    }
    }
    return s->offset;
}

/* Called by VSRCload for every source declared "external". Names are vx<id>. */
double getvsrcval_lab(double t, char *name)
{
    int id = atoi(name + 2);
    return (id >= 0 && id < MAX_SRC) ? wave(id, t) : 0.0;
}

static double next_corner(const Src *s, double t)
{
    double p, base, best = 1e30, c[4], w;
    int i, n = 0;
    if (!s->on || s->freq <= 0) return 1e30;
    if (s->kind == W_SQUARE) {
        w = edge_width(s) * s->freq;
        c[n++] = 0; c[n++] = w; c[n++] = s->duty; c[n++] = s->duty + w;
    } else if (s->kind == W_TRI) {
        c[n++] = frac(s->duty / 2.0); c[n++] = frac(1.0 - s->duty / 2.0);
    } else return 1e30;
    p = s->phase + s->freq * (t - s->t0);
    base = floor(p);
    for (i = 0; i < n; i++) {
        double k = base + c[i], tc;
        while (k <= p + 1e-9) k += 1.0;
        tc = s->t0 + (k - s->phase) / s->freq;
        if (tc < best) best = tc;
    }
    return best;
}

/* Hook in dctran.c, after a time point has been accepted. Non-zero = pause. */
int labspice_accept(CKTcircuit *ckt)
{
    unsigned k = ring_n & (RING - 1);
    double t = ckt->CKTtime;
    int i;
    ring_t[k] = t;
    for (i = 0; i < nprobe; i++)
        ring_v[i * RING + k] = probe[i] >= 0 ? (float) ckt->CKTrhsOld[probe[i]] : 0.0f;
    ring_n++;
    steps += 1;
    {
        const double *x = ckt->CKTrhsOld;
        double dt = t - last_t;
        for (i = 0; i < nmon; i++) {
            Mon *m = &mon[i];
            double *o = &mon_out[i * MON_FIELDS];
            double v = (m->a > 0 ? x[m->a] : 0.0) - (m->b > 0 ? x[m->b] : 0.0);
            double u = m->prev;
            if (dt > 0) {   /* trapezoid between accepted points; exact for v^2 of a line */
                o[0] += dt;
                o[1] += 0.5 * (u + v) * dt;
                o[2] += (u * u + u * v + v * v) / 3.0 * dt;
                o[3] += (u * v >= 0 ? 0.5 * fabs(u + v) : 0.5 * (u * u + v * v) / fabs(u - v)) * dt;
                if ((u > m->thr) == (v > m->thr)) { if (v > m->thr) o[6] += dt; }
                else { double f = fabs(((u > v ? u : v) - m->thr) / (u - v)); o[6] += f * dt; }
            }
            if (v < o[4]) o[4] = v;
            if (v > o[5]) o[5] = v;
            if (!m->high && v > m->thr + m->hyst) {
                double tc = dt > 0 && v != u ? last_t + dt * (m->thr - u) / (v - u) : t;
                if (tc < last_t || tc > t) tc = t;
                m->high = 1;
                if (o[7] == 0) o[8] = tc;
                o[7] += 1; o[9] = tc;
            } else if (m->high && v < m->thr - m->hyst) m->high = 0;
            o[10] = v;
            m->prev = v;
        }
    }
    for (i = 0; i < ncross; i++) {
        Cross *c = &cross[i];
        const double *x = ckt->CKTrhsOld;
        double d = (c->a > 0 ? x[c->a] : 0.0) - (c->b > 0 ? x[c->b] : 0.0) - c->thr, dt = t - last_t;
        if ((d > 0) != (c->prev > 0)) c->tlast = t;
        else if (dt > 0) {
            double slope = (d - c->prev) / dt;
            if (d * slope < 0) {
                double h = 0.9 * -d / slope, lo = fmax(2e-9, 3e-4 * (t - c->tlast));
                if (h < lo) h = lo;
                if (h < ckt->CKTdelta) ckt->CKTdelta = h;
            }
        }
        c->prev = d;
    }
    last_t = t;
    for (i = 0; i < MAX_SRC; i++) {
        Src *s = &src[i];
        if (s->lim > 0 && s->branch > 0) {
            /* constant-current regulation: lower the output until the load draws the limit */
            double a = fabs(ckt->CKTrhsOld[s->branch]), set = fabs(s->offset), c = fmin(s->clamp, set), n;
            if (a > s->lim || c < set) {
                n = a > 1e-9 ? fmin(set, fmax(1e-6, c * s->lim / a)) : set;
                if (fabs(n - c) > 2e-4 * set) {     /* dead band keeps the settled value constant */
                    double h = t - s->t_lim;
                    s->clamp = c + (n - c) * (1.0 - exp(-(h > 0 ? h : 0) / LIM_TAU));
                    ckt->CKTorder = 1;              /* no trapezoidal ringing on the output capacitor */
                    if (ckt->CKTdelta > LIM_TAU / 4) ckt->CKTdelta = LIM_TAU / 4;
                }
            }
            s->t_lim = t;
        }
        if (s->on && s->next <= t + ckt->CKTminBreak) {
            s->next = next_corner(s, t);
            if (s->next < 1e29) CKTsetBreak(ckt, s->next);
        }
    }
    return t >= target || steps >= step_stop;
}

static int on_char(char *msg, int id, void *u)
{
    int n = (int) strlen(msg);
    NG_IGNORE(id); NG_IGNORE(u);
    if (!strncmp(msg, "stderr", 6) && (strstr(msg, "rror") || strstr(msg, "singular") ||
        strstr(msg, "too small") || strstr(msg, "aborted"))) failed = 1;
    if (loglen + n + 2 >= LOGCAP) {
        int half = LOGCAP / 2;
        memmove(logbuf, logbuf + loglen - half, (size_t) half);
        loglen = half;
    }
    if (n + 2 < LOGCAP / 2) {
        memcpy(logbuf + loglen, msg, (size_t) n);
        loglen += n;
        logbuf[loglen++] = '\n';
        logbuf[loglen] = 0;
    }
    return 0;
}
static int on_exit_req(int st, NG_BOOL im, NG_BOOL q, int id, void *u)
{
    NG_IGNORE(st); NG_IGNORE(im); NG_IGNORE(q); NG_IGNORE(id); NG_IGNORE(u);
    failed = 2;
    return 0;
}

EMSCRIPTEN_KEEPALIVE int lab_init(void)
{
    int r;
    ngSpice_nospinit();
    ngSpice_nospiceinit();
    r = ngSpice_Init(on_char, NULL, on_exit_req, NULL, NULL, NULL, NULL);
    if (!r) ngspice_register_builtins();
    return r;
}

EMSCRIPTEN_KEEPALIVE int lab_cmd(const char *c)
{
    labspice_live = 0;
    char *copy = strdup(c);
    int r = ngSpice_Command(copy);
    free(copy);
    return r;
}

/* Load a deck passed as one newline separated string. */
EMSCRIPTEN_KEEPALIVE int lab_load(const char *deck)
{
    char *copy = strdup(deck), *p, **lines;
    int n = 1, i = 0, r;
    for (p = copy; *p; p++) if (*p == '\n') n++;
    lines = calloc((size_t) n + 1, sizeof(char *));
    p = copy;
    while (p) {
        char *e = strchr(p, '\n');
        if (e) *e++ = 0;
        if (*p) lines[i++] = p;
        p = e;
    }
    lines[i] = NULL;
    failed = 0;
    nprobe = 0;
    nmon = 0;
    ncross = 0;
    ring_n = 0;
    last_t = 0;
    r = ngSpice_Circ(lines);
    free(lines);
    free(copy);
    return r;
}

static CKTcircuit *cur(void)
{
    return ft_curckt ? ft_curckt->ci_ckt : NULL;
}

EMSCRIPTEN_KEEPALIVE int lab_node(const char *name)
{
    CKTcircuit *ckt = cur();
    CKTnode *n;
    if (!ckt) return -1;
    for (n = ckt->CKTnodes; n; n = n->next)
        if (n->name && cieq(n->name, name)) return n->number;
    return -1;
}
EMSCRIPTEN_KEEPALIVE int lab_add_probe(const char *name)
{
    int n = lab_node(name);
    if (nprobe >= MAX_PROBE) return -2;
    probe[nprobe++] = n;
    return n < 0 ? -1 : nprobe - 1;
}
/* Statistics of v(a)-v(b). thr/hyst drive the high-time and edge counters. */
EMSCRIPTEN_KEEPALIVE int lab_add_monitor(int a, int b, double thr, double hyst)
{
    Mon *m;
    if (nmon >= MAX_MON) return -1;
    m = &mon[nmon];
    m->a = a; m->b = b; m->thr = thr; m->hyst = hyst; m->prev = 0; m->high = 0;
    return nmon++;
}
EMSCRIPTEN_KEEPALIVE void lab_add_cross(int a, int b, double thr)
{
    Cross *c;
    if (ncross >= MAX_CROSS || a < 0 || b < 0) return;
    c = &cross[ncross++];
    c->a = a; c->b = b; c->thr = thr; c->prev = 0; c->tlast = last_t;
}
EMSCRIPTEN_KEEPALIVE void lab_mon_clear(int i)
{
    double *o = &mon_out[i * MON_FIELDS];
    memset(o, 0, sizeof(double) * MON_FIELDS);
    o[4] = 1e300; o[5] = -1e300;
}
EMSCRIPTEN_KEEPALIVE double *lab_mon_out(void) { return mon_out; }
EMSCRIPTEN_KEEPALIVE int lab_mon_fields(void) { return MON_FIELDS; }

/* Copy of a result vector (for .op and .ac runs): returns length, -1 if absent. */
EMSCRIPTEN_KEEPALIVE int lab_vec(const char *name, double **re, double **im)
{
    char *copy = strdup(name);
    pvector_info v = ngGet_Vec_Info(copy);
    static double *br, *bi;
    int i, n;
    free(copy);
    if (!v) return -1;
    n = v->v_length;
    br = realloc(br, sizeof(double) * (size_t) (n + 1));
    bi = realloc(bi, sizeof(double) * (size_t) (n + 1));
    for (i = 0; i < n; i++) {
        br[i] = v->v_realdata ? v->v_realdata[i] : v->v_compdata[i].cx_real;
        bi[i] = v->v_realdata ? 0.0 : v->v_compdata[i].cx_imag;
    }
    *re = br; *im = bi;
    return n;
}
EMSCRIPTEN_KEEPALIVE double lab_value(int node)
{
    CKTcircuit *ckt = cur();
    return ckt && node >= 0 && ckt->CKTrhsOld ? ckt->CKTrhsOld[node] : NAN;
}

/* Digital state of an event node: 0, 1, 2 = unknown, -1 = no such node. */
EMSCRIPTEN_KEEPALIVE int lab_digital(const char *name)
{
    CKTcircuit *ckt = cur();
    int i;
    if (!ckt || !ckt->evt || !ckt->evt->info.node_table) return -1;
    for (i = 0; i < ckt->evt->counts.num_nodes; i++)
        if (cieq(ckt->evt->info.node_table[i]->name, name)) {
            Digital_t *d = ckt->evt->data.node ? (Digital_t *) ckt->evt->data.node->rhsold[i].node_value : NULL;
            return d ? (int) d->state : 2;
        }
    return -1;
}

EMSCRIPTEN_KEEPALIVE void lab_src(int id, int on, int kind, double offset, double amp,
                                  double freq, double phase, double duty, double rise, int keep_phase)
{
    Src *s = &src[id];
    if (id < 0 || id >= MAX_SRC) return;
    if (keep_phase && s->on && s->freq > 0)
        phase = frac(s->phase + s->freq * (last_t - s->t0));
    s->on = on; s->kind = kind; s->offset = offset; s->amp = amp; s->freq = freq;
    s->phase = phase; s->t0 = last_t; s->duty = duty; s->rise = rise; s->next = 0;
    if (!keep_phase) { s->lim = 0; s->branch = 0; }
    s->clamp = 1e30;
}
EMSCRIPTEN_KEEPALIVE void lab_src_limit(int id, double lim, int branch)
{
    src[id].lim = lim; src[id].branch = branch; src[id].clamp = 1e30; src[id].t_lim = last_t;
}
EMSCRIPTEN_KEEPALIVE double lab_src_phase(int id)
{
    return frac(src[id].phase + src[id].freq * (last_t - src[id].t0));
}
EMSCRIPTEN_KEEPALIVE double lab_src_at(int id, double t) { return wave(id, t); }
EMSCRIPTEN_KEEPALIVE void lab_src_reset(void) { memset(src, 0, sizeof src); }

/* A source or resistance has just been stepped: restart integration with a
   small first-order step so the old derivative is not carried over the edge. */
EMSCRIPTEN_KEEPALIVE void lab_touch(double dt)
{
    CKTcircuit *ckt = cur();
    if (!ckt) return;
    ckt->CKTorder = 1;
    if (dt > ckt->CKTdelmin && ckt->CKTdelta > dt) ckt->CKTdelta = dt;
}
EMSCRIPTEN_KEEPALIVE void lab_maxstep(double dt)
{
    CKTcircuit *ckt = cur();
    if (!ckt) return;
    ckt->CKTmaxStep = dt;
    if (ckt->CKTcurJob) ((TRANan *) ckt->CKTcurJob)->TRANmaxStep = dt; /* re-read on every resume */
    ckt->CKTdelmin = 1e-11 * dt;
    ckt->CKTminBreak = dt * 5e-5;
}

/* Advance the transient analysis. 0 = reached `until`, 2 = stopped after `max_steps` (call again), 1 = error.
   The step limit keeps a circuit that oscillates at MHz from holding the thread. */
EMSCRIPTEN_KEEPALIVE int lab_run(int first, double until, int max_steps)
{
    int r;
    target = until;
    step_stop = steps + max_steps;
    labspice_live = 1;
    ft_intrpt = FALSE;
    r = first ? ngSpice_Command("run") : ngSpice_Command("resume");
    return (r || failed) ? 1 : last_t >= until ? 0 : steps >= step_stop ? 2 : 1;
}
/* new threshold for a running monitor */
EMSCRIPTEN_KEEPALIVE void lab_mon_thr(int i, double thr, double hyst) { mon[i].thr = thr; mon[i].hyst = hyst; mon[i].high = mon[i].prev > thr; }

EMSCRIPTEN_KEEPALIVE double lab_time(void) { return last_t; }
EMSCRIPTEN_KEEPALIVE double lab_steps(void) { return steps; }
/* Newton iterations so far, to spot circuits that converge badly */
EMSCRIPTEN_KEEPALIVE double lab_iters(void) { return ft_curckt ? ((CKTcircuit *) ft_curckt->ci_ckt)->CKTstat->STATnumIter : 0; }
EMSCRIPTEN_KEEPALIVE unsigned lab_ring_count(void) { return ring_n; }
EMSCRIPTEN_KEEPALIVE int lab_ring_size(void) { return RING; }
EMSCRIPTEN_KEEPALIVE double *lab_ring_time(void) { return ring_t; }
EMSCRIPTEN_KEEPALIVE float *lab_ring_values(void) { return ring_v; }
EMSCRIPTEN_KEEPALIVE int lab_failed(void) { return failed; }
EMSCRIPTEN_KEEPALIVE const char *lab_log(void) { return logbuf; }
EMSCRIPTEN_KEEPALIVE void lab_log_clear(void) { loglen = 0; logbuf[0] = 0; failed = 0; }

/* Release the loaded circuit and its plots so repeated rewiring does not leak. */
EMSCRIPTEN_KEEPALIVE void lab_unload(void)
{
    if (ft_curckt) ngSpice_Command("remcirc");
    ngSpice_Command("destroy all");
}
