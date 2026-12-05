import { z } from "zod";

/*
 * zod makes its fastest parsers with `new Function`. A page policy
 * (Content-Security-Policy) with no `unsafe-eval` forbids that. zod then
 * takes its plain path by itself, but it finds out by trying, and the
 * browser writes an error for the try on every page load.
 *
 * With this setting zod does not try. It must be set before the first
 * schema is used, so `main.tsx` takes this file in before the app.
 */
z.config({ jitless: true });
