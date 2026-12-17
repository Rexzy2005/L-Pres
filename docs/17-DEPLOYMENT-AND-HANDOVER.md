# Deployment and handover

Current work prepares the database-backed API without wiring it into Vercel. Nothing in the backend PR requires logging in to the Neon CLI.

- [Render runtime, security, migration and environment instructions](19-BACKEND-DELIVERY.md)
- [Neon project and connection setup](18-NEON-INFRASTRUCTURE.md)
- [Frontend service cutover and authorization boundaries](17-FRONTEND-BACKEND-HANDOFF.md)
- [Verification and rollout gates](13-TESTING-AND-QUALITY-ASSURANCE.md)

Order: review and verify GitHub checks, authorize production database migration separately, confirm the approved revision and backend roles, deploy Render explicitly, confirm readiness on the intended origin, then connect each frontend service. Do not put shared database URIs, S3 credentials, device credentials or notification secrets in the frontend.
