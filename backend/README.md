# Backend (planned)

Node.js + Express API with MySQL and Prisma (schema and migrations).

It will pull data from the Keenon API, store history in MySQL and serve the frontend.
The frontend already calls it through `frontend/src/api/client.js` when `VITE_API_MODE=http`;
the response shapes it expects are in [../docs/api-contract.md](../docs/api-contract.md).
