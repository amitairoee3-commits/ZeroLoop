#!/usr/bin/env bash
set -e
eof="$(date)"
echo "[$of] Validating n8n lead triage blueprint..."
if [ -f "workflows/lead-triage-enrichment.json" ]; then
    echo "✅ Workflow JSON verified."
else
    echo "❌ Error: Workflow JSON missing!"
    exit 1
fi
if [ -f "public/index.html" ]; then
    echo "✅ Landing page verified."
else
    echo "❌ Error: Landing page missing!"
    exit 1
fi
echo "🚀 Exp-002 pack ready for distribution!"
