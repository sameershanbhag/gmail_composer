import { z } from "zod";
import { CATEGORY_NAMES } from "./taxonomy";

/** Per-item classification result (reason-first: `think` precedes `category`). */
export const ClassificationItemSchema = z.object({
  index: z.number().int(),
  think: z.string().optional(),
  category: z.enum(CATEGORY_NAMES),
  confidence: z.number().min(0).max(1),
  important: z.boolean(),
});
export type ClassificationItem = z.infer<typeof ClassificationItemSchema>;

export const ClassificationBatchSchema = z.object({
  results: z.array(ClassificationItemSchema),
});
export type ClassificationBatch = z.infer<typeof ClassificationBatchSchema>;

/**
 * Raw JSON Schema handed to LM Studio via `response_format: json_schema`.
 * `think` is FIRST so the constrained generation reasons before committing to a
 * label — this materially improves accuracy on small/local models.
 */
export function classificationJsonSchema(): Record<string, unknown> {
  const item = {
    type: "object",
    properties: {
      index: { type: "integer" },
      think: { type: "string" },
      category: { type: "string", enum: CATEGORY_NAMES },
      confidence: { type: "number" },
      important: { type: "boolean" },
    },
    required: ["index", "think", "category", "confidence", "important"],
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: { results: { type: "array", items: item } },
    required: ["results"],
    additionalProperties: false,
  };
}
