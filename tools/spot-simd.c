// SIMD version of the Spot subset of optics.js:bTrace (no OPL or pupil API).
// Build with tools/build-spot-simd.mjs. Do not enable fast-math or contraction:
// the scalar JS tracer is the reference, including the exact Newton stop step.
#include <wasm_simd128.h>

typedef double Pair __attribute__((ext_vector_type(2)));
typedef long long Mask __attribute__((ext_vector_type(2)));
static inline Pair root(Pair x) { return (Pair)wasm_f64x2_sqrt((v128_t)x); }
static inline Pair absolute(Pair x) { return (Pair)wasm_f64x2_abs((v128_t)x); }
static inline int both(Mask m) { return wasm_i64x2_bitmask((v128_t)m) == 3; }
static inline Pair choose(Mask m, Pair a, Pair b) {
    return (Pair)wasm_v128_bitselect((v128_t)a, (v128_t)b, (v128_t)m);
}

typedef struct {
    double mode, z, c, k, mu, aperture, sd2, count, offset;
} Surface;

// 0 = clipped, 1 = valid, 2 = retrace from the original pupil point in JS.
// A block stays in L1. Within a surface the ray pairs are independent.
typedef struct { Pair x, y, z, dx, dy, dz, status; } Ray;
#define BLOCK 128
void trace(const Surface *surface, int ns, const Pair *ex, const Pair *ey,
           Pair *ox, Pair *oy, Pair *status, int n, int finite,
           double z0, double dz, double aux, double sn, double cs, double image) {
    const double *data = (const double *)surface;
    const double wide = 0.17364817766693041; // Math.cos(80 * Math.PI / 180)
    Ray rays[BLOCK];
    int end = (n + 1) / 2;
    for (int start = 0; start < end; start += BLOCK) {
        int len = end - start < BLOCK ? end - start : BLOCK;
        for (int j = 0; j < len; ++j) {
            Pair x = ex[start+j], y = ey[start+j];
            Ray *r = rays+j;
            r->status = (Pair)1.0; r->z = (Pair)z0;
            if (finite) {
                y -= aux;
                Pair length = root(x*x + y*y + dz*dz);
                r->x = (Pair)0.0; r->y = (Pair)aux;
                r->dx = x/length; r->dy = y/length; r->dz = dz/length;
            } else {
                r->x = x; r->y = y - sn*aux;
                r->dx = (Pair)0.0; r->dy = (Pair)sn; r->dz = (Pair)cs;
            }
        }
        for (int i = 0; i < ns; ++i) {
            const Surface *s = surface+i;
            double mu = s->mu, m2 = mu*mu, c = s->c, k1 = 1+s->k;
            for (int j = 0; j < len; ++j) {
                Ray *r = rays+j;
                Mask live = r->status == 1.0;
                if (both(~live)) continue;
                Pair vx = r->dx, vy = r->dy, vz = r->dz;
                Pair tp = -(r->z - s->z)/vz;
                Pair lx = r->x + tp*vx, ly = r->y + tp*vy;
                Pair x = lx, y = ly, z = (Pair)0.0, s2;
                Mask ordinary;
                if (s->mode == 1) {
                    ordinary = vz >= 1e-9;
                    s2 = 1 - m2*(1 - vz*vz);
                    r->dx = mu*vx; r->dy = mu*vy; r->dz = root(s2);
                } else {
                    Pair h = c*(lx*lx + ly*ly), g = c*(lx*vx + ly*vy) - vz;
                    ordinary = (vz >= wide) & (g < 0.0);
                    if (s->mode == 2) {
                        Pair dl = g*g - c*h, xi = root(dl), t = h/(xi-g);
                        x = lx + t*vx; y = ly + t*vy; z = t*vz;
                        Pair nz = 1 - c*z;
                        ordinary &= nz > 0.0;
                        s2 = 1 - m2*(1 - dl);
                        Pair f = root(s2) - mu*xi, fc = f*c;
                        r->dx = mu*vx - fc*x; r->dy = mu*vy - fc*y; r->dz = mu*vz + f*nz;
                    } else {
                        Pair dl = g*g - c*(vx*vx + vy*vy + k1*vz*vz)*h;
                        Pair t = h/(root(dl)-g), e, r2;
                        Mask done;
                        for (int it = 0;; ++it) {
                            x = lx + t*vx; y = ly + t*vy; z = t*vz; r2 = x*x + y*y;
                            Pair ps = (Pair)0.0, pe = (Pair)0.0;
                            for (int m = (int)s->count - 1; m >= 0; --m) {
                                double a = data[(int)s->offset + m];
                                ps = ps*r2 + a; pe = pe*r2 + (2*m+4)*a;
                            }
                            Pair sq = root(1 - (k1*c*c)*r2), inv = 1/(sq*(1+sq));
                            e = c*((1+sq)*inv) + r2*pe;
                            Pair residual = z - (c*r2*(sq*inv) + r2*r2*ps);
                            done = absolute(residual) < 1e-11;
                            if (it == 4 || both(done | ~live)) break;
                            t = choose(done, t, t - residual/(vz - e*(x*vx + y*vy)));
                        }
                        ordinary &= (dl >= 0.0) & done;
                        Pair iz = 1/root(e*e*r2 + 1), nx = -(e*x*iz), ny = -(e*y*iz);
                        Pair ci = vx*nx + vy*ny + vz*iz;
                        s2 = 1 - m2*(1 - ci*ci);
                        Pair f = root(s2) - mu*ci;
                        r->dx = mu*vx + f*nx; r->dy = mu*vy + f*ny; r->dz = mu*vz + f*iz;
                    }
                }
                Pair r2 = x*x + y*y;
                Mask pass = (s2 >= 0.0) & (r2 <= s->sd2);
                if (s->aperture > 0) pass &= root(r2)/s->aperture <= 1.0000001;
                Pair next = choose(ordinary, choose(pass,(Pair)1.0,(Pair)0.0), (Pair)2.0);
                r->status = choose(live, next, r->status);
                r->x = x; r->y = y; r->z = z + s->z;
            }
        }
        for (int j = 0; j < len; ++j) {
            Ray *r = rays+j;
            Pair t = (image - r->z)/r->dz;
            ox[start+j] = r->x + t*r->dx; oy[start+j] = r->y + t*r->dy;
            status[start+j] = choose((r->status == 1.0) & (absolute(r->dz) < 1e-12), (Pair)0.0, r->status);
        }
    }
}
