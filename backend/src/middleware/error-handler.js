/**
 * Centralized Express error-handling middleware.
 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = err?.status || err?.statusCode || 500;
  console.error(
    `[API Error] ${req.method} ${req.originalUrl} -> ${statusCode} (${err?.type || err?.name || "Error"})`
  );

  if (
    err?.type === "entity.parse.failed" ||
    (err instanceof SyntaxError && statusCode === 400 && "body" in err)
  ) {
    return res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body."
      }
    });
  }

  if (err?.type === "entity.too.large" || statusCode === 413) {
    return res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds the allowed size limit."
      }
    });
  }

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal server error occurred."
    }
  });
}
