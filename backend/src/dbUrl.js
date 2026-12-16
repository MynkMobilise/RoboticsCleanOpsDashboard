// Builds the MySQL connection string from separate keys in .env, so no DATABASE_URL is kept there:
//   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
// User and password are URL-encoded, so passwords may contain @, :, / and other special characters.

const REQUIRED = ['DB_HOST', 'DB_USER', 'DB_NAME'];

export function databaseUrl(env = process.env) {
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing database settings in backend/.env: ${missing.join(', ')}`);
  const user = encodeURIComponent(env.DB_USER);
  const pass = env.DB_PASSWORD ? `:${encodeURIComponent(env.DB_PASSWORD)}` : '';
  const port = env.DB_PORT || '3306';
  return `mysql://${user}${pass}@${env.DB_HOST}:${port}/${encodeURIComponent(env.DB_NAME)}`;
}
