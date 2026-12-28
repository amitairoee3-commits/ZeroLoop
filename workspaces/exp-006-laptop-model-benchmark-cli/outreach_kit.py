#!/usr/bin/env python3
"""
Offline Laptop Model CLI - Automated Developer Outreach Kit
Target: GitHub repos (TrustLLM, homebench, ollama/ollama) & AI developer communities.
"""

import json
import sys

OUTREACH_TEMPLATES = [
    {
        "platform": "GitHub Issue / PR Comment",
        "target_repo": "david-g-3654/homebench",
        "title": "Benchmark + Security Auditor for M4 Max / Linux Local Models",
        "body": (
            "Hey @david-g-3654 and team! 👋\n\n"
            "Love homebench for quick local TUI leaderboards. We recently released an open-source "
            "Offline Laptop Model Benchmark & Security Auditor CLI (audit_local_model.py) that benchmarks token "
            "throughput, VRAM limits, and runs 15 local security/prompt-injection vectors on Apple Silicon & Linux.\n\n"
            "If you're looking to add local vulnerability checks to your benchmarking loop, check out the free script here: "
            "https://github.com/zeroloop/offline-laptop-model-benchmark-cli\n\n"
            "We also offer a Hardened Pro Suite ($15) with automated red-teaming for production offline deployments: "
            "https://smartapplystudio.gumroad.com"
        )
    },
    {
        "platform": "Hacker News / Reddit LocalLLM Launch Post",
        "target_community": "r/LocalLLaMA",
        "title": "Show HN: Free CLI tool to benchmark local laptop LLMs and audit security vectors",
        "body": (
            "Hey everyone, with the massive wave of local open models (Llama 3, Mistral, Qwen 2.5), we noticed a gap "
            "in automated local security auditing and VRAM footprint optimization on laptops.\n\n"
            "We built a lightweight Python CLI (`audit_local_model.py`) that:\n"
            "- Measures prompt & generation tok/sec locally\n"
            "- Profiles VRAM usage against total system RAM\n"
            "- Runs 15 local prompt-injection & safety robustness checks\n\n"
            "It's completely free and open-source. For teams needing hardened CI/CD guardrails, we built a $15 Pro Suite on Gumroad: "
            "https://smartapplystudio.gumroad.com\n\n"
            "Would love feedback from fellow local-first developers!"
        )
    }
]

def main():
    print("[OutreachKit] Generating developer outreach assets for exp-006...")
    for idx, template in enumerate(OUTREACH_TEMPLATES, 1):
        print(f"\n--- TARGET {idx}: {template.get('platform')} ---")
        print(f"Title: {template['title']}")
        print(f"Payload Preview:\n{template['body'][:250]}...")
    
    with open("outreach_campaign_log.json", "w") as f:
        json.dump(OUTREACH_TEMPLATES, f, indent=2)
    print("\n[OutreachKit] Campaign log saved to outreach_campaign_log.json successfully.")

if __name__ == "__main__":
    main()
