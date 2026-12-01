---
trigger: model_decision
description: "Apply when designing, building, or modifying AI agents, LLM pipelines, MCP servers, tool-calling workflows, RAG systems, or multi-agent orchestrations."
---

# Agentic AI & LLM Security (OWASP Securing Agentic Applications)

Use these patterns to harden AI agents, MCP servers, and RAG/tool pipelines without blocking experimentation:

1. **Least-Privilege Tool Scoping & Ephemeral Identity:**
   - Scope each agent and MCP server to the minimum tools and data needed for its role.
   - Propagate short-lived, scoped tokens (OAuth/JWT/RBAC/ABAC) per acting user—never pass broad admin or static super-user credentials to sub-agents.
2. **Human-in-the-Loop (HITL) Approval Gates:**
   - Require explicit user confirmation or staged approval before executing high-impact or irreversible tool actions (state mutations, external API writes, deletions, financial transfers, or bulk data exports).
3. **Prompt Injection Defense-in-Depth:**
   - Maintain strict separation between system instructions and untrusted data (user text, retrieved RAG chunks, web pages, tool outputs).
   - Validate all tool arguments and LLM structured outputs against strict schemas before execution.
   - Enforce egress allowlisting for agent HTTP/fetch tools to prevent SSRF and data exfiltration.
4. **AI-BOM & Provenance Tracking:**
   - Pin model identifiers/versions and prompt templates in version control.
   - Emit structured audit trails for tool invocations (acting user, agent role, tool name, validated inputs, and outcome/diff) without logging raw secrets or PII.
