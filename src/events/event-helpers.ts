import type { EventRecord } from "./authz.js";

export function toEventJson(row: EventRecord) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    budgetAmount: row.budget_amount,
    budgetCurrency: row.budget_currency,
    organiserId: row.organiser_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const eventBodySchema = {
  type: "object",
  required: ["name", "budgetAmount"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 200 },
    description: { type: "string", maxLength: 2000 },
    budgetAmount: { type: "number", exclusiveMinimum: 0 },
    // Currency is hardcoded to EUR: any client-sent budgetCurrency is ignored.
  },
};

export const eventPatchSchema = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 1, maxLength: 200 },
    description: { type: "string", maxLength: 2000 },
    budgetAmount: { type: "number", exclusiveMinimum: 0 },
    // Currency is hardcoded to EUR: any client-sent budgetCurrency is ignored.
  },
};
