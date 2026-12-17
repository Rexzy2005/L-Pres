# Public marketplace

The landing navigation and footer link to `/marketplace`. Visitors can browse published feed, processed manure and livestock without signing in. Request opens the existing sign-in flow for a guest. New users can choose Create account, then livestock or crop farmer, and complete normal onboarding. Approved market partner access still requires an invitation and normal institutional approval.

The selected listing UUID is the only supported return hint across the auth screens. After successful sign-in or completed onboarding, the user returns to that listing. Nothing is submitted automatically. The existing authenticated workspace then shows listing details and the quantity and message form when that account is permitted to request that resource. Livestock requests remain restricted to approved market partners.

## Visibility

Existing listings are private by default. Sellers can explicitly opt in with **Show in the public marketplace** and can turn it off again in Edit listing. Draft, paused, closed, removed, exhausted and ineligible listings never appear in the catalogue. Public cards use illustrative category photos, not private photos from a seller. Price, quantity, type and product title are exposed; exact location, seller identity, farm and animal identifiers, product photos, free-form descriptions, and contact details are excluded. Product titles that contain apparent contact information or precise coordinates are replaced with a neutral product label. Sellers should put no personal information in the product title.

The additive Alembic migration only backfills the exact authorized, explicitly Demo-tagged fictional pitch listings. The same fictional sample data does not modify admin or existing workspace permissions.

## Release order

Apply the checked-in migration through the protected GitHub Actions production migration workflow, deploy the FastAPI service on Render, then publish the frontend on Vercel. Check the public route and role-gated request workflow through GitHub Actions. No new secrets, frontend credential exposure, anonymous mutations or Jari changes.
