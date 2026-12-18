import { z } from 'zod';

// GET /api/reception/resume takes no query parameter.
export const receptionResumeQuerySchema = z.object({}).strict();
