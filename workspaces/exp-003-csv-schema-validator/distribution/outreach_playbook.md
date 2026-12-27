# Distribution & Developer Outreach Playbook

## Goal
Drive targeted, zero-cost developer traffic from Hacker News, Reddit, and Dev.to to the browser-based and CLI CSV Schema Validator, converting 2-5% of visitors to the $19 Pro Schema Preset Pack.

---

## 1. Hacker News (Show HN)

**Timing:** Tuesday or Wednesday at 9:00 AM EST.

**Title:**
`Show HN: Zero-dependency browser and CLI CSV validator to catch bad data fast`

**Post Body:**
> Hi HN,
>
> Whenever we build customer or partner CSV importers, half our time goes into writing custom type validation, catching missing columns, and debugging date string corruptions.
>
> I built a lightweight, zero-dependency browser and CLI tool that lets you paste a CSV and a strict JSON schema to instantly inspect exact row/column errors before ingestion. Runs 100% locally in client memory (no data leaves your machine).
>
> - **Try it instantly:** [Link to index.html / hosted demo]
> - **CLI & Source:** Open source / single-file utility
>
> Would love feedback on the error reporting format and edge cases with large CSVs (>50MB)!

---

## 2. Reddit: r/webdev & r/dataengineering

**Post Title:**
`Stop writing custom CSV validation scripts for every client onboarding`

**Post Body:**
> Every time a SaaS client needs to import data, their CSVs arrive with stray quotes, mixed date formats (`MM/DD/YYYY` vs `YYYY-MM-DD`), and missing required fields that crash backend workers.
>
> I put together a zero-dependency CSV schema validator that runs in the browser or via CLI. You define required types (`string`, `number`, `boolean`, `date`, `email`), and it flags exact row and column errors immediately.
>
> Built it because I was tired of writing the same boilerplate. It's free to use in the browser: [Link to tool].
>
> Curious how other folks handle CSV validation in your web apps—do you use libraries like Zod/Joi or custom parsers?

---

## 3. Conversion Funnel Optimization
1. **Free Tier:** Instant browser validation with 3 sample schemas (Stripe, Generic, Contacts).
2. **Pro Upsell ($19):** Download the production-ready schema pack for Shopify, Stripe payouts, HubSpot, and n8n webhook imports via Gumroad.
