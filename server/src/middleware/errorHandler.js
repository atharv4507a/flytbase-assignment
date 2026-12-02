import { AppError } from '../utils/errors.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Not Found',
    code: 'NOT_FOUND',
    path: req.originalUrl,
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({
      error: 'Request body is too large.',
      code: 'PAYLOAD_TOO_LARGE',
    });
    return;
  }

  if (err instanceof AppError) {
    const body = {
      error: err.message,
      code: err.code,
    };
    if (err.details !== undefined) {
      body.details = err.details;
    }
    res.status(err.statusCode).json(body);
    return;
  }

  if (err?.name === 'ValidationError') {
    res.status(400).json({
      error: 'Validation failed.',
      code: 'MONGOOSE_VALIDATION_ERROR',
    });
    return;
  }

  if (err?.name === 'CastError') {
    res.status(400).json({
      error: 'Invalid identifier format.',
      code: 'INVALID_ID',
    });
    return;
  }

  console.error('[server] Unhandled error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    code: 'INTERNAL_ERROR',
  });
}
