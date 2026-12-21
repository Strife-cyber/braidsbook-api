# Security

Please do not open a public issue for a security problem. Tell the maintainers privately (a direct
message to the repository owner, or a private GitHub security advisory on this repository) and give
the steps to reproduce it. We will answer, fix it and credit you if you want.

What we protect: passwords (argon2), sessions (short-lived tokens, rotating refresh tokens), personal
data (never logged), and every record behind a role and an ownership check. Secrets live in
environment variables only.
