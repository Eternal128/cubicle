// The ports the browser tests use: the demo server, and the hosted demo one above it.
// Set CUBICLE_E2E_PORT to run a second copy of the suite alongside another one
// (another checkout, or another agent on the same machine).
export const PORT = Number(process.env.CUBICLE_E2E_PORT ?? 4790);
export const HOSTED_PORT = PORT + 1;
export const HOSTED_URL = `http://localhost:${HOSTED_PORT}`;
