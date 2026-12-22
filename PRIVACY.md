# Privacy Policy — Nudgelet MCP

**Effective Date:** December 21, 2026  
**Developer / Vendor:** Sheetaal-Dev  

## 1. Overview
**Nudgelet MCP** is a native Atlassian Forge application (`Runs on Atlassian` eligible) designed to protect data processed within your Atlassian Cloud site.

## 2. Data Processed
Nudgelet MCP accesses only the Jira, Confluence, and Teamwork Graph data explicitly authorized by your site administrator and invoking user scopes (`read:jira-work`, `write:jira-work`, `read:confluence-content.summary`, `write:confluence-content`, `write:page:confluence`, `read:space:confluence`, and `read:graph:*:atlassian`).

## 3. Data Storage & Third-Party Egress
- **No External Servers:** Nudgelet MCP runs 100% on Atlassian's Forge cloud infrastructure.
- **No Third-Party Egress:** No Jira issues, Confluence pages, comments, or user data are transmitted to external servers, third-party databases, or external LLM providers.
- **No Personal Data Sale or Sharing:** Customer data is never sold, rented, or shared with third parties.

## 4. Data Retention & Deletion
Nudgelet MCP does not maintain an external database. Any comments, labels, or Confluence pages created by your explicit actions live solely inside your Atlassian Cloud site and are subject to your organization's Atlassian retention policies. Uninstalling the app immediately revokes all API access.

## 5. Contact
For privacy questions or support requests, please open an issue on the project's GitHub repository or contact the vendor via the Atlassian Marketplace support portal.
