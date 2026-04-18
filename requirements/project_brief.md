# Cashlo.ai — Developer Brief (April 2026)

**Full-Stack Developer Needed**
AI SaaS · Cashlo.ai · Lead Response + Payment Recovery for Service Businesses

url:
https://www.upwork.com/jobs/~022045229390179649961

---

## 1. Project Overview

| Field            | Detail                                                                                                                                      |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| **Product**      | AI SaaS for small service businesses (contractors, tradespeople)                                                                            |
| **What it does** | Replies to leads in 60 seconds via AI, chases overdue invoices automatically, tracks quotes, and requests Google reviews — all on autopilot |
| **Prototype**    | Complete — all 12 screens built in a single HTML file. Zero design work needed.                                                             |
| **Handoff docs** | Full developer handoff document provided: tech stack, integrations, built vs backend, design tokens                                         |
| **Scheduling**   | Calendly integration required for appointment booking — owner sets availability once, AI offers slots to leads automatically                |

---

## 2. What's Already Built — Zero Design Work Required

- **Complete UI — all 12 screens:** Dashboard, Lead Inbox, Invoices, Contacts, Quotes, Reviews, Settings, Analytics, Widget config, Sequences, Appointments, Cash Forecast.
- **PWA package (95% done):** `manifest.json`, service worker, SMS alert logic with quiet hours, push notification handler. Needs VAPID keys + app icons only.
- **Design system:** Full CSS variable system, colour tokens, typography (Plus Jakarta Sans + DM Mono), all components documented in the prototype.
- **Developer handoff doc:** Tech stack recommendation, all integrations specified, screen-by-screen backend requirements, cost estimates. Start building day one.

---

## 3. Your Job

### Backend & Infrastructure

- [ ] Node.js / Next.js API backend
- [ ] PostgreSQL database (Supabase or Railway)
- [ ] Auth with Clerk or Supabase (email + Google SSO)
- [ ] Multi-tenant data isolation per business account
- [ ] Anthropic Claude API — AI reply generation
- [ ] Payment Risk Score™ + Client DNA™ logic (server-side)
- [ ] Follow-up sequence scheduler (cron jobs)
- [ ] Embeddable lead widget (`widget.cashlo.ai`)
- [ ] Stripe Billing — 3 plans ($49 / $99 / $249/mo)
- [ ] PWA push endpoint + VAPID key setup (~65 min)
- [ ] Deploy: Vercel (frontend) + Railway (backend/DB)

### Integrations to Wire Up

| Integration                  | Requirements                                                 | Launch Phase |
| :--------------------------- | :----------------------------------------------------------- | :----------- |
| **QuickBooks Online**        | OAuth, invoice sync, webhooks                                | Phase 1      |
| **Gmail / Google Workspace** | Lead monitoring, send                                        | Phase 1      |
| **Outlook / Microsoft 365**  | Lead monitoring, send                                        | Phase 1      |
| **Google Business Profile**  | Review requests + rating                                     | Phase 1      |
| **Calendly**                 | Appointment booking, availability sync, booking confirmation | Phase 1      |
| **Stripe**                   | Payment links in invoice follow-ups                          | Phase 2      |
| **Twilio SMS**               | Follow-up escalation + owner alerts                          | Phase 2      |

---

## 4. Skills Required

| Must have                               | Nice to have                | You will **NOT** need to                |
| :-------------------------------------- | :-------------------------- | :-------------------------------------- |
| Node.js or Next.js                      | Anthropic API experience    | Design anything — prototype is done     |
| PostgreSQL                              | QuickBooks API              | Write product copy                      |
| REST APIs + OAuth 2.0                   | Twilio SMS                  | Build from scratch — spec is complete   |
| React (or ability to port HTML → React) | PWA / service workers       | Make tech stack decisions — all decided |
| Vercel + Railway deployment             | Google Business Profile API |                                         |
| Webhooks + cron job scheduling          |                             |                                         |
| Stripe Billing integration              |                             |                                         |

---

## 5. Mobile Requirements & PWA

PWA installs on the owner's phone home screen like a native app. PWA files are pre-built and included in the handoff. Developer wires them up and builds responsive layouts.

### PWA Status — built vs needs wiring

| Item                      | Status          | Developer action required                                                |
| :------------------------ | :-------------- | :----------------------------------------------------------------------- |
| `manifest.json`           | **Built**       | Add 192px + 512px PNG app icons. Place in `/public` folder.              |
| Service worker (`sw.js`)  | **Built**       | Register in app entry point. Configure cache for offline screens.        |
| Push notification handler | **Built**       | Wire to server-side push endpoint. Generate VAPID keys (~10 min).        |
| SMS alert logic (7 types) | **Built**       | Quiet hours logic pre-coded. Connect to Twilio + wire event triggers.    |
| VAPID keys                | **Needs setup** | Run `npx web-push generate-vapid-keys` — store in environment variables. |
| Server push endpoint      | **Needs build** | `POST /api/push` — accepts subscription object, stores per user in DB.   |
| Responsive layout         | **Needs build** | Full mobile responsive — see breakpoint rules below.                     |
| Add to Home Screen prompt | **Needs build** | Trigger install prompt after user's 2nd login session.                   |

---

## 6. Mobile Layout — How Each Screen Collapses on Phone

| Screen                | Desktop (prototype)              | Mobile — what to build                                                                                             |
| :-------------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| **Global navigation** | Fixed 226px left sidebar         | Bottom tab bar: Dashboard, Leads, Invoices, Contacts, More. Hamburger slides in remaining screens.                 |
| **Dashboard**         | 4-col metrics + 2-col grid       | 2-col metrics stacked to single col. Cards stack vertically. **PRIMARY owner screen — must be perfect on mobile.** |
| **Lead Inbox**        | 3-col: list / chat / actions     | List view → tap lead → full-screen chat. Bottom bar: Approve draft / Create quote. Back to list.                   |
| **Invoices**          | 2-col: detail / sequence sidebar | Single column. Sequence steps in accordion. Mark as Paid is a sticky bottom button.                                |
| **Quotes**            | 2-col: list / detail             | List → tap → full-screen detail. Send follow-up + Mark approved as sticky bottom buttons.                          |
| **Contacts**          | 3-col: list / detail / sidebar   | List → tap → detail with DNA bars + timeline. Invoice/quote history in collapsible sections.                       |
| **Settings**          | 2-col: nav / content panel       | Full-screen settings list → tap section → full-screen settings page. Back button to return.                        |
| **Analytics**         | 4-col metrics + 2-col charts     | 2-col metrics stacked. Charts stack + scroll. ROI hero card stays prominent at top.                                |

---

## 7. SMS + Push Alert Types — All 7 with Quiet Hours Rules

| Alert type                       | Quiet hours rule                                           | Server trigger event                                      |
| :------------------------------- | :--------------------------------------------------------- | :-------------------------------------------------------- |
| **Hot lead arrived (score 75+)** | **ALWAYS immediate — bypasses quiet hours, no exceptions** | Lead qualifies ≥75 during AI scoring                      |
| **Lead replied to AI draft**     | Immediate if outside quiet hours                           | Inbound reply detected in monitored email inbox           |
| **Invoice paid**                 | Held until 8am if paid during quiet hours                  | QuickBooks webhook: invoice status changes to `PAID`      |
| **Invoice risk escalated**       | Held until quiet hours end                                 | Payment Risk Score crosses threshold of 70                |
| **Quote opened by client**       | Immediate if outside quiet hours                           | Tracking pixel or link click on sent quote                |
| **New Google review received**   | Immediate if outside quiet hours                           | Google Business Profile API new review webhook            |
| **Daily morning briefing**       | Always at 8am user local time (opt-in, off by default)     | Scheduled cron — summary of open leads + overdue invoices |

---

## 8. Hard UI/UX Rules

- Min tap target **44×44px** on all buttons and nav items
- **Hot lead SMS always bypasses quiet hours** — no exceptions
- **Approve AI draft** must be a single tap from the push notification
- **Mark invoice as paid** reachable in 2 taps or fewer on mobile
- **No horizontal scrolling** at 390px width (iPhone 14)
- Test on **iOS Safari + Android Chrome** — both must work

### Breakpoints

| Breakpoint                | Layout                        |
| :------------------------ | :---------------------------- |
| **Mobile** — `< 768px`    | Single column, bottom nav bar |
| **Tablet** — `768–1024px` | Condensed sidebar, 2-col max  |
| **Desktop** — `> 1024px`  | Full layout as per prototype  |

> **Reference:** `cashlo-simple-view.html` in the handoff shows the simplified mobile layout designed for tradespeople. Use as the mobile design reference.

---

## 9. How to Apply

To apply, please include:

1. Examples of SaaS products you've built — especially anything with OAuth, webhooks, or AI APIs
2. Your honest estimate for the full build (time + cost)
3. Any experience with QuickBooks, Gmail, or Anthropic APIs specifically
4. Confirm you've read this brief and can start within 1 week

> Applications without portfolio examples will not be considered.
> No agencies — solo developer or small team (2 max) only.

---

_Cashlo.ai · Developer Brief · April 2026 · cashlo.ai · Confidential_
