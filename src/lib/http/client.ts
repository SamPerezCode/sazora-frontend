import { z } from "zod";
import { API_BASE_URL } from "../../config/env";
import type { ApiFieldError } from "../../types/api";

import {
  observeOperation,
  readOperationStamp,
} from "../operations-sync";

const errorResponseSchema = z.object({
  status: z.literal("error"),
  code: z.string(),
  message: z.string(),
  errors: z
    .array(
      z.object({
        field: z.string(),
        message: z.string(),
      })
    )
    .default([]),
});

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: ApiFieldError[];

  constructor(
    status: number,
    code: string,
    message: string,
    errors: ApiFieldError[] = []
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  accessToken?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
  timeoutMs?: number;
}

type UnauthorizedListener = (accessToken: string) => void;

const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeToUnauthorized(
  listener: UnauthorizedListener
): () => void {
  unauthorizedListeners.add(listener);

  return () => {
    unauthorizedListeners.delete(listener);
  };
}

async function sendRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestOptions = {},
  binary = false,
  accept = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
): Promise<T> {
  const headers = new Headers({
    Accept: binary ? accept : "application/json",
  });

  const multipart = options.body instanceof FormData;

  if (options.body !== undefined && !multipart) {
    headers.set("Content-Type", "application/json");
  }

  if (options.accessToken) {
    headers.set("Authorization", `Bearer ${options.accessToken}`);
  }

  const timeoutSignal = AbortSignal.timeout(
    options.timeoutMs ?? 15_000
  );
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let response: Response;
  let payload: unknown;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body:
        options.body === undefined
          ? undefined
          : options.body instanceof FormData
            ? options.body
            : JSON.stringify(options.body),
      credentials: "omit",
      cache: options.cache,
      signal,
    });

    payload =
      response.status === 204
        ? null
        : binary && response.ok
          ? {
              blob: await response.blob(),
              contentDisposition: response.headers.get(
                "Content-Disposition"
              ),
            }
          : await response.json().catch(() => null);
  } catch (error: unknown) {
    if (options.signal?.aborted) {
      throw error;
    }

    throw new ApiError(
      0,
      timeoutSignal.aborted ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      timeoutSignal.aborted
        ? "La solicitud tardó demasiado. Intenta nuevamente."
        : "No pudimos conectar con el servidor. Revisa tu conexión."
    );
  }

  options.signal?.throwIfAborted();

  if (timeoutSignal.aborted) {
    throw new ApiError(
      0,
      "REQUEST_TIMEOUT",
      "La solicitud tardó demasiado. Intenta nuevamente."
    );
  }

  if (!response.ok) {
    if (response.status === 401 && options.accessToken) {
      for (const listener of unauthorizedListeners) {
        listener(options.accessToken);
      }
    }

    const parsedError = errorResponseSchema.safeParse(payload);

    throw new ApiError(
      response.status,
      parsedError.success ? parsedError.data.code : "HTTP_ERROR",
      parsedError.success
        ? parsedError.data.message
        : "No fue posible completar la solicitud.",
      parsedError.success ? parsedError.data.errors : []
    );
  }

  const parsedResponse = schema.safeParse(payload);

  if (!parsedResponse.success) {
    const issues = parsedResponse.error.issues;

    const validationErrors = issues.map((issue) => ({
      field: issue.path.map(String).join(".") || "(respuesta)",
      message: issue.message,
    }));

    if (import.meta.env.DEV) {
      const monetaryFields = new Set([
        "subtotal",
        "total",
        "netSubtotal",
        "taxTotal",
        "unitPrice",
        "lineTotal",
        "unitNetPrice",
        "unitTaxAmount",
        "lineNetTotal",
        "lineTaxTotal",
        "taxRate",
      ]);

      for (const issue of issues) {
        let received: unknown = payload;

        for (const segment of issue.path) {
          if (
            received === null ||
            typeof received !== "object" ||
            !Object.prototype.hasOwnProperty.call(received, segment)
          ) {
            received = undefined;
            break;
          }

          received = (received as Record<PropertyKey, unknown>)[
            segment
          ];
        }

        const field =
          issue.path.map(String).join(".") || "(respuesta)";

        const fieldName = String(
          issue.path[issue.path.length - 1] ?? ""
        );

        const monetary = monetaryFields.has(fieldName);

        const safeNumericString =
          typeof received === "string" &&
          received.length <= 80 &&
          /^[\d\s.,+\-eE]+$/.test(received);

        const safeValue =
          received === undefined
            ? "(ausente)"
            : received === null
              ? null
              : monetary &&
                  (typeof received === "number" || safeNumericString)
                ? received
                : "(valor omitido por privacidad)";

        console.error("[API INVALID_RESPONSE]", {
          method: options.method ?? "GET",
          endpoint: `${API_BASE_URL}${path.split("?")[0]}`,
          httpStatus: response.status,
          field,
          code: issue.code,
          message: monetary
            ? issue.message
            : `Validación fallida: ${issue.code}`,
          received: safeValue,
          receivedType:
            received === null
              ? "null"
              : Array.isArray(received)
                ? "array"
                : typeof received,
        });
      }
    }

    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El servidor devolvió una respuesta inesperada.",
      validationErrors
    );
  }

  return parsedResponse.data;
}

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestOptions = {}
): Promise<T> {
  const token = options.accessToken ?? "";

  const write = !!options.method && options.method !== "GET";

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const stamp = token ? readOperationStamp(token, path) : 0;

      const result = await sendRequest(path, schema, options);

      if (
        !write &&
        token &&
        stamp !== readOperationStamp(token, path)
      ) {
        options.signal?.throwIfAborted();
        continue;
      }

      observeOperation(token, path, result, write);

      return result;
    }

    throw new ApiError(
      409,
      "STALE_READ",
      "La información cambió mientras se consultaba. Actualiza antes de continuar."
    );
  } catch (cause) {
    // Reconciliar también una escritura
    // cuyo resultado sea incierto.
    if (write) {
      observeOperation(token, path, null, true);
    }

    throw cause;
  }
}

export function requestBlob(
  path: string,
  options: Omit<RequestOptions, "method" | "body"> = {},
  accept = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
) {
  return sendRequest(
    path,
    z.object({
      blob: z.instanceof(Blob),
      contentDisposition: z.string().nullable(),
    }),
    { ...options, method: "GET" },
    true,
    accept
  );
}

export async function requestPdf(
  path: string,
  options: Omit<RequestOptions, "method" | "body"> = {}
): Promise<Blob> {
  const { blob } = await requestBlob(
    path,
    { ...options, cache: "no-store" },
    "application/pdf"
  );

  const contentType = blob.type.split(";")[0].trim().toLowerCase();

  if (contentType !== "application/pdf" || blob.size === 0) {
    throw new ApiError(
      502,
      "INVALID_PDF",
      "El servidor no devolvió un documento PDF válido."
    );
  }

  return blob;
}
