# ILMS decision log

## DEC-001: Build the product frontend first

The current approved brief replaces the standalone demo with the actual ILMS product frontend within the existing Next.js application. The canonical requirements and role/security documents remain unchanged. Use scoped asynchronous services for identity, operations and temporary local data. Keep the backend unchanged unless the authorized GPS hardware contract permits verified work. The storage adapter can be replaced with FastAPI clients without changing screen navigation. Frontend permissions are not a production authority.

## DEC-002: Preserve Git history and verify remotely

The demonstration PR was already merged. Remove its user-facing implementation through the replacement review PR rather than rewriting main or undoing unrelated changes. Retain reusable domain behavior and regression cases. GitHub Actions is the only verification environment; no developer-machine builds, dependencies or tests are required.
