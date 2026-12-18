// WHAT: Validate the required production environment configuration before startup.
// HOW:  Reject production startup when SESSION_SECRET is absent or blank, or when SESSION_COOKIE_SECURE is set to a value other than true/false.

if (process.env.NODE_ENV === "production") {
  if (!process.env.SESSION_SECRET?.trim()) {
    process.stderr.write("SESSION_SECRET must be set in production.");
    process.exit(1);
  }

  const cookieSecure = process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase();
  if (cookieSecure && cookieSecure !== "true" && cookieSecure !== "false") {
    process.stderr.write("SESSION_COOKIE_SECURE must be true or false when set.");
    process.exit(1);
  }
}
