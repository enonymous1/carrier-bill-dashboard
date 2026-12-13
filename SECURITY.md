# Security

This is a static, client-side tool. Bill PDFs are parsed in the visitor's
browser and never transmitted; the Content-Security-Policy sets
`connect-src 'none'`. Parsed bills are stored only if the visitor opts in
(IndexedDB on their device) and can be cleared from the page.

Please do not attach real bills to issues or pull requests. Report
vulnerabilities privately via GitHub Security Advisories on this repo.
