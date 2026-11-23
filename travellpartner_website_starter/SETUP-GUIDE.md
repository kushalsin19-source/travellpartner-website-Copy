# Travellpartner website — launch guide

## Included
- Responsive homepage with premium navy, ivory and champagne-gold styling
- Destination discovery section and six sample packages
- Filters for India, International and Honeymoon packages
- WhatsApp enquiry buttons and contact details
- Enquiry form that opens WhatsApp with customer details pre-filled
- Basic admin landing page

## Important limitations
- Package prices are illustrative placeholders. Confirm and replace before publishing.
- Enquiry details are passed to WhatsApp; they are not saved in a database or emailed automatically.
- Images are remotely loaded from Unsplash. Review image terms and replace with owned/licensed images before commercial launch.
- `/admin/` is a setup landing page, not yet an operational package editor. A secure CMS needs backend setup and testing.

## Preview
Unzip the folder and open `index.html` in a browser. A local server (for example VS Code Live Server) is recommended.

## Deploy free with Cloudflare Pages and GitHub
1. Create a Cloudflare account: https://dash.cloudflare.com/sign-up
2. Create a GitHub repository such as `travellpartner-website`.
3. Upload the contents of this folder to the repository root.
4. In Cloudflare, open Workers & Pages → Create → Pages → Connect to Git.
5. Select the repository, choose no framework preset, leave build command empty, and use the repository root as the output directory.
6. Deploy and test the `pages.dev` URL.
7. In the Pages project, add `travellpartner.in` under Custom domains and follow the DNS instructions shown by Cloudflare.

## GoDaddy DNS and email caution
Before changing nameservers or DNS records, copy and preserve existing MX, TXT, CNAME and other records used by email/services. Do not change nameservers until you have checked them. The contact email in this build is a Gmail address; if any domain-based mail service is configured, preserve its DNS records.

## Admin dashboard — next phase
To make package add/edit/delete/publish work, connect a backend such as Supabase, create an admin login restricted to the business account, configure row-level security and storage, then implement and test package management. Never expose a service-role key in frontend code.

## Before launch
- Replace all sample package prices, itinerary details and images with verified content.
- Add privacy policy, terms, cancellation/refund policy and company details.
- Test all links and forms on mobile and desktop.
- Confirm DNS and HTTPS after deployment.
