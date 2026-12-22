/**
 * Handle unknown /api/* routes with a consistent JSON 404 response.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "API endpoint not found."
    }
  });
}
