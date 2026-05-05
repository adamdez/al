# Legacy Retirement Readiness

This note tracks contained legacy surfaces that still exist but are no longer canonical.

Do not delete any of these blindly.

Containment is already in place when:

- the live chat loader reads only canonical vault sections
- repo-local instruction files point back to the vault doctrine stack
- legacy folders are not treated as active memory

## Matrix

| Surface | Current state | Live references found | Retirement readiness | Next safe action | Retirement criteria |
| --- | --- | --- | --- | --- | --- |
| `al-boreland-vault/00-Al-Boreland-Core/` | contained legacy vault tree | self-references inside legacy notes; historical links in old handoff docs | inspect dependency first | snapshot then archive once link-break plan exists | export/snapshot taken, no active bridge/prompt references, acceptable Obsidian link breakage or redirect plan |
| `al-boreland-vault/01-Dominion-Homes/` | contained legacy vault tree | self-references inside legacy notes | inspect dependency first | snapshot then archive | same as above |
| `al-boreland-vault/02-WrenchReady-Mobile/` | contained legacy vault tree | self-references inside legacy notes | inspect dependency first | snapshot then archive | same as above |
| `al-boreland-vault/03-Tina-AI-Tax-Agent/` | contained legacy vault tree | self-references inside legacy notes | historically referenced only | snapshot then archive | confirm no active prompt or bridge reads; snapshot taken |
| `al-boreland-vault/04-Personal-Life/` | contained legacy vault tree | self-references inside legacy notes | historically referenced only | snapshot then archive | confirm no active prompt or bridge reads; snapshot taken |
| `al-boreland-vault/05-Health-Checks/` | contained legacy vault tree | self-references inside legacy notes | inspect dependency first | inspect dependency first | confirm no automated writers still target it; snapshot taken |
| `al-boreland-vault/Board.md` | legacy board model | links from legacy handoff docs and legacy index | inspect dependency first | inspect dependency first | no live docs or prompts depend on it; replacement links accepted |
| `al-boreland-vault/Index.md` | legacy vault index | self-contained legacy navigation only | ready to retire after snapshot | snapshot then archive | snapshot/export taken and no user workflow depends on it |
| Supabase `vault_documents` legacy sections (`00-Al-Boreland-Core`, `01-Dominion-Homes`, `02-WrenchReady-Mobile`, `03-Tina-AI-Tax-Agent`, `04-Personal-Life`, `05-Health-Checks`) | contained in storage, excluded from canonical loader | no current canonical loader hits; may still exist for history/search | inspect dependency first | export rows, mark legacy in storage, then archive later | export rows first, confirm no n8n or manual workflow depends on them, then archive or mark legacy in storage |
| `dominionhomedeals/docs/plans/2026-04-04-al-mcp-server.md` | historical plan doc with old vault map | local plan doc only | dead and historical | archive | mark historical or move under archive docs when convenient |

## Known Live Non-References

These surfaces are no longer treated as canonical by the current runtime:

- `C:\Users\adamd\Desktop\dominionhomedeals\src\app\api\al\chat\route.ts`
- `C:\Users\adamd\Desktop\al-mcp-server\index.js`
- `C:\Users\adamd\Desktop\al-mcp-server\seed-vault.js`

The current canonical loader scope is:

- `CLAUDE.md`
- `01-Decisions`
- `02-Doctrine`
- `03-Businesses`
- `04-Build-Queue`
- `05-References`

## Safe Next Step

Archive only the clearly dead historical plan docs first.

For everything else:

1. snapshot/export first
2. verify no executable loader or prompt reads it
3. verify no automation still writes it
4. only then archive or retire
