import { z } from 'zod';
import { MERCHANT_STATUSES } from '../application/policy.js';
import { APPLICATION_STATUSES } from '../domain/application.js';

const QUESTION_KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;

/** The applicant's answers so far (files are uploaded one by one). */
export const SaveDraftSchema = z.object({
  answers: z
    .record(z.string().max(40), z.unknown())
    .refine((answers) => Object.keys(answers).length <= 100, 'Too many answers'),
});
export type SaveDraftBody = z.infer<typeof SaveDraftSchema>;

/** One document or photo, base64 (up to 10 MB of file). */
export const UploadFileSchema = z.object({
  fieldKey: z.string().regex(QUESTION_KEY, 'Unknown question'),
  fileName: z.string().trim().min(1).max(260),
  content: z.string().min(1).max(14_000_000),
});
export type UploadFileBody = z.infer<typeof UploadFileSchema>;

export const SubmitSchema = z
  .object({
    /** The applicant read the requirements their answers do not meet and submits anyway. */
    confirmDecline: z.boolean().optional(),
  })
  .optional()
  .default({});
export type SubmitBody = z.infer<typeof SubmitSchema>;

/** A new version of the form and criteria (checked against policy.ts by the service). */
export const PolicyChangeSchema = z.object({
  config: z.record(z.string(), z.unknown()),
  note: z.string().trim().max(1000).nullish(),
});
export type PolicyChangeBody = z.infer<typeof PolicyChangeSchema>;

export const PolicyVersionParam = z.coerce.number().int().min(1).max(1_000_000);

export const ApplicationListQuery = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  outcome: z.enum(['PASS', 'REVIEW', 'DECLINE']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ApplicationListQueryDto = z.infer<typeof ApplicationListQuery>;

export const RequestInfoSchema = z.object({
  message: z.string().trim().min(5, 'Say what the applicant should change').max(1000),
  fields: z.array(z.string().regex(QUESTION_KEY)).max(80).default([]),
});
export type RequestInfoBody = z.infer<typeof RequestInfoSchema>;

export const DeclineSchema = z.object({
  reason: z.string().trim().min(5, 'Give the applicant a reason').max(1000),
});
export type DeclineBody = z.infer<typeof DeclineSchema>;

export const ApproveSchema = z.object({
  note: z.string().trim().max(1000).nullish(),
  /** Overrides the branch the applicant chose (null: none). */
  branchId: z.string().trim().max(64).nullish(),
  bnplEnabled: z.boolean().optional(),
  merchantStatus: z.enum(MERCHANT_STATUSES).optional(),
});
export type ApproveBody = z.infer<typeof ApproveSchema>;

export const NoteSchema = z.object({ message: z.string().trim().min(1).max(2000) });
export type NoteBody = z.infer<typeof NoteSchema>;
