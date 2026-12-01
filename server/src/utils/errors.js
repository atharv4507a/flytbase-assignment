export class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function parseWithSchema(schema, payload) {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      400,
      'Validation failed.',
      'VALIDATION_ERROR',
      parsed.error.flatten().fieldErrors,
    );
  }
  return parsed.data;
}
