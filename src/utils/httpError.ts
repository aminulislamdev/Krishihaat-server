// Create an Error that carries an HTTP status code.
// The central error handler reads statusCode and answers with it,
// so a service can simply throw httpError(404, "Not found").
export const httpError = (statusCode: number, message: string) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};
