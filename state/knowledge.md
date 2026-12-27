# ZeroLoop Team Knowledge Base

> Real learnings gathered from live web research (Hacker News, Ask HN, GitHub Repos/Issues, npm, Reddit read-only, YouTube).
> Read BEFORE every cycle so the team never repeats generic ideas.

### Spreadsheet-to-JSON Data Pipelines
- **Learned:** Raw parsers like SheetJS dump data without guardrails, creating silent downstream API failures for operations teams.
- **Apply by:** Directs our product focus toward automated schema validation and instant error reporting, which B2B buyers will pay for.
  Sources: https://github.com/chatmcp/mcpso/issues/1 · https://github.com/fly51fly/aicoco/issues/3 · https://github.com/me-fake-you/clearsheet-offers/issues/3 · https://www.npmjs.com/package/hyperformula

### Spreadsheet to JSON Workflow Bottlenecks
- **Learned:** Developers don't just want to read xlsx files; they need automated type-safety and row-level error reporting to prevent bad data from crashing internal databases.
- **Apply by:** Ensures our utility solves a painful validation bottleneck rather than just duplicating basic open-source parsing libraries.
  Sources: https://github.com/chatmcp/mcpso/issues/1 · https://github.com/fly51fly/aicoco/issues/3 · https://github.com/me-fake-you/clearsheet-offers/issues/3 · https://www.npmjs.com/package/hyperformula

### Spreadsheet-to-JSON API workflow bottlenecks
- **Learned:** Developers and ops teams rely heavily on raw libraries like exceljs and SheetJS but lack an instant, zero-setup transformer for schema validation.
- **Apply by:** Directly targets a painful data-ingestion bottleneck where users will gladly pay $19 for a lifetime license to save hours of manual script writing.
  Sources: https://github.com/chatmcp/mcpso/issues/1 · https://github.com/fly51fly/aicoco/issues/3 · https://github.com/me-fake-you/clearsheet-offers/issues/3 · https://www.npmjs.com/package/hyperformula

### High-Converting UI/UX Design Systems
- **Learned:** Top-performing indie tools prioritize extreme typographic clarity and single-focus layouts over excessive visual flair.
- **Apply by:** Keeps the RateCraft redesign focused on conversion mechanics rather than aesthetic noise.

### High-Converting UI/UX Aesthetics
- **Learned:** Modern high-converting SaaS designs lean away from sterile corporate blue into high-contrast editorial typography, deliberate whitespace, and micro-interactions.
- **Apply by:** Guides our RateCraft CSS overhaul so it feels like a premium $50/mo tool instead of a student side project.

### Modern CSS & High-Converting SaaS UI
- **Learned:** Developers often build functional tools that fail to convert because of weak visual hierarchy, low contrast, and unpolished spacing.
- **Apply by:** Guides our RateCraft redesign to adopt proven SaaS aesthetic standards that build instant trust and drive higher conversion.

