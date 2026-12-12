# MMHVAULT Customer Service V0.13 — Netlify closed candidate

Replaces the proposed Cloudflare gateway hosting for this project only. Existing Cloudflare resources and Supabase Auth-Staging Edge Function V1 remain unchanged.

Source: 9ffc7e8491b06b050213b1e96975c97c7b28369d. The three static assets are exact copies (support.html renamed index.html). The page retains RELEASE_ENABLED=false. The eight API routes always reject operation, and never read credentials or forward requests. No runtime secrets, packages, database or platform account changes.

## Candidate configuration

Use an isolated project on a verified eligible Free plan only. Repository branch customer-service/v013-netlify-closed; base tests/cs-v013-netlify; publish public; functions netlify/functions. Confirm effective path settings and disable automatic deployments where supported. Deployment needs explicit approval, and an eligible account owner must authorize any repository connection. A public closed preview still exposes its static shell; obtain approval before publishing. Do not authorize broader access than required.

## Next acceptance gates

1. Confirm plan eligibility, free credit availability, and no automatic paid recharge.
2. Verify the closed static shell and same-origin POST 503; no secrets or real data.
3. Implement reviewed Netlify platform context.ip adapter; verify spoof resistance, site/origin pinning, forwarding deadlines, secure cookie preservation, and provider JWT handling. The existing signed gateway and fixed target transport are candidates for reuse, not activated in this build.
4. Separate approved TLS, limited synthetic credentials, real isolation and login/chat acceptance; preserve MFA, IP policy and audit safeguards.
5. Explicit approval for release. No production data or authentication modification.

References: https://docs.netlify.com/build/functions/api/ and https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
