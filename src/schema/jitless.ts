// Side-effect module: run zod without code generation.
//
// By default zod probes `new Function` when a schema is *constructed* and, if it works,
// compiles a fast path. Under a strict CSP (no unsafe-eval, see public/_headers) that probe is
// reported in the console as a violation. zod reads the setting at schema construction time,
// so this module must be evaluated before any schema exists: it is the first import of the
// application entry point (src/main.tsx) and of src/schema/validate.ts.
import { z } from 'zod';

z.config({ jitless: true });
