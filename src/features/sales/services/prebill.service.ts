import { z } from "zod";
import {
  ApiError,
  request,
  requestPdf,
} from "../../../lib/http/client";

export type PaperWidth = 58 | 80;

export interface PrebillAttempt {
  idempotencyKey: string;
  started: boolean;
  prebillId?: string;
}

const prebillSchema = z.object({
  id: z.uuid(),
  paperWidth: z.union([z.literal(58), z.literal(80)]),
  order: z.object({
    id: z.string().regex(/^[1-9]\d*$/),
  }),
});

const readResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    prebill: prebillSchema,
  }),
});

const createResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    created: z.boolean(),
    prebill: prebillSchema,
  }),
});

function basePath(orderId: string): string {
  return `/orders/${encodeURIComponent(orderId)}/prebills`;
}

function validateDocument(
  prebill: z.infer<typeof prebillSchema>,
  orderId: string,
  paperWidth: PaperWidth,
  expectedId: string
): string {
  if (
    prebill.order.id !== orderId ||
    prebill.paperWidth !== paperWidth ||
    prebill.id !== expectedId
  ) {
    throw new ApiError(
      502,
      "PREBILL_RESPONSE_MISMATCH",
      "La precuenta recibida no corresponde a esta solicitud."
    );
  }

  return prebill.id;
}

async function resolvePrebill(
  token: string,
  orderId: string,
  paperWidth: PaperWidth,
  attempt: PrebillAttempt,
  signal: AbortSignal
): Promise<string> {
  if (attempt.prebillId) return attempt.prebillId;

  // Si ya se intentó crear, consultar primero por el mismo UUID.
  if (attempt.started) {
    try {
      const response = await request(
        `${basePath(orderId)}/${encodeURIComponent(
          attempt.idempotencyKey
        )}`,
        readResponseSchema,
        {
          accessToken: token,
          signal,
          cache: "no-store",
        }
      );

      attempt.prebillId = validateDocument(
        response.data.prebill,
        orderId,
        paperWidth,
        attempt.idempotencyKey
      );

      return attempt.prebillId;
    } catch (cause) {
      // Solo crear si el backend confirma que ese documento no existe.
      if (
        !(cause instanceof ApiError) ||
        cause.status !== 404 ||
        cause.code !== "PREBILL_NOT_FOUND"
      ) {
        throw cause;
      }
    }
  }

  signal.throwIfAborted();

  attempt.started = true;

  const response = await request(
    basePath(orderId),
    createResponseSchema,
    {
      method: "POST",
      accessToken: token,
      signal,
      body: {
        idempotencyKey: attempt.idempotencyKey,
        paperWidth,
      },
    }
  );

  attempt.prebillId = validateDocument(
    response.data.prebill,
    orderId,
    paperWidth,
    attempt.idempotencyKey
  );

  return attempt.prebillId;
}

export async function loadPrebillPdf(
  token: string,
  orderId: string,
  paperWidth: PaperWidth,
  attempt: PrebillAttempt,
  signal: AbortSignal
): Promise<Blob> {
  const prebillId = await resolvePrebill(
    token,
    orderId,
    paperWidth,
    attempt,
    signal
  );

  return requestPdf(
    `${basePath(orderId)}/${encodeURIComponent(prebillId)}/pdf`,
    {
      accessToken: token,
      signal,
    }
  );
}

export async function getDurablePrebillAttempt(
  scope: string,
  revision: string,
  paperWidth: PaperWidth
): Promise<PrebillAttempt> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([scope, revision, paperWidth])
    )
  );

  const fingerprint = Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");

  const key = `sazora.prebill-emission.v1:${fingerprint}`;

  const schema = z.object({
    idempotencyKey: z.uuid(),
    started: z.literal(true),
  });

  try {
    const stored = localStorage.getItem(key);

    if (stored) {
      return schema.parse(JSON.parse(stored));
    }

    // Persistir antes de emitir. El servicio consultará primero
    // por este UUID y solo creará si no existe.
    const attempt = {
      idempotencyKey: crypto.randomUUID(),
      started: true as const,
    };

    localStorage.setItem(key, JSON.stringify(attempt));

    return attempt;
  } catch {
    throw new ApiError(
      0,
      "PREBILL_STORAGE_UNAVAILABLE",
      "No pudimos conservar la identidad de la precuenta. Revisa el almacenamiento del navegador antes de continuar."
    );
  }
}
