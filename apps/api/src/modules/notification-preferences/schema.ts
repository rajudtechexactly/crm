import { z } from "zod";
import { isKnownEventKey } from "../../shared/notifications/events.js";

export const updatePreferenceBodySchema = z
  .object({
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    inApp: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.email !== undefined ||
      v.sms !== undefined ||
      v.inApp !== undefined,
    { message: "At least one of email/sms/inApp must be supplied" },
  );

export type UpdatePreferenceBody = z.infer<typeof updatePreferenceBodySchema>;

export const eventTypeParamSchema = z.object({
  eventType: z
    .string()
    .refine(isKnownEventKey, { message: "Unknown notification event type" }),
});

export type EventTypeParam = z.infer<typeof eventTypeParamSchema>;
