import { loadConfig, type AuthorityLevel } from "./config.js";
import { initializeDatabase, withDatabase } from "./db.js";
import { generateAndStoreDailyBrief } from "./brief.js";
import {
  createDecision,
  createRun,
  getBusinessById,
  listBusinesses,
  listDecisions,
  listReports,
  listRuns,
  listTools,
  seedCoreData,
} from "./repository.js";

function getFlag(args: string[], flag: string): string | undefined {
  const key = `--${flag}`;
  const exact = args.find((arg) => arg.startsWith(`${key}=`));
  if (exact) {
    return exact.slice(key.length + 1);
  }

  const index = args.indexOf(key);
  if (index >= 0) {
    return args[index + 1];
  }

  return undefined;
}

function printHelp(): void {
  console.log(`AL runtime commands

  init
  seed
  status
  list-businesses
  list-tools
  create-run --run-type review --business dominion --status open --notes "Weekly operating review."
  log-decision --business dominion --title "Keep scope narrow" --summary "Stage 0 only." --rationale "The kernel should stay inspectable." --authority recommend
  daily-brief
`);
}

async function ensureInitialized(): Promise<ReturnType<typeof loadConfig>> {
  const config = loadConfig();
  await initializeDatabase(config);
  return config;
}

function parseNullableBusinessId(value: string | undefined): string | null {
  if (!value || value === "none" || value === "null" || value === "shared") {
    return null;
  }

  return value;
}

function parseAuthorityLevel(value: string | undefined): AuthorityLevel {
  const authority = value || "recommend";

  if (
    authority !== "info" &&
    authority !== "recommend" &&
    authority !== "execute_if_safe" &&
    authority !== "human_approval_required"
  ) {
    throw new Error(
      `Invalid authority level "${authority}". Use info, recommend, execute_if_safe, or human_approval_required.`,
    );
  }

  return authority;
}

function assertBusinessExists(
  db: Parameters<typeof getBusinessById>[0],
  businessId: string | null,
): void {
  if (!businessId) {
    return;
  }

  const business = getBusinessById(db, businessId);
  if (!business) {
    throw new Error(`Unknown business "${businessId}". Run list-businesses to see valid ids.`);
  }
}

async function run(): Promise<void> {
  const [, , command, ...args] = process.argv;

  if (!command) {
    printHelp();
    return;
  }

  const config = await ensureInitialized();

  switch (command) {
    case "init": {
      console.log(`Initialized AL database at ${config.dbPath}`);
      return;
    }

    case "seed": {
      await withDatabase(config, async (db) => {
        seedCoreData(db);
      });
      console.log("Seeded AL Kernel businesses and tools.");
      return;
    }

    case "status": {
      await withDatabase(config, async (db) => {
        const businesses = listBusinesses(db);
        const decisions = listDecisions(db, true);
        const runs = listRuns(db, 5);
        const tools = listTools(db);
        const reports = listReports(db, 3);

        console.log(`AL root: ${config.alRoot}`);
        console.log(`Database: ${config.dbPath}`);
        console.log("");
        console.log("Businesses:");
        for (const business of businesses) {
          console.log(`- ${business.name} (${business.id}) | ${business.primary_kpi} | ${business.status}`);
        }
        console.log("");
        console.log(`Open decisions: ${decisions.length}`);
        console.log(`Recent runs: ${runs.length}`);
        console.log(`Tools tracked: ${tools.length}`);
        console.log(`Reports stored: ${reports.length}`);
      });
      return;
    }

    case "list-businesses": {
      await withDatabase(config, async (db) => {
        const businesses = listBusinesses(db);
        for (const business of businesses) {
          console.log(
            `${business.id} | ${business.name} | ${business.type} | KPI: ${business.primary_kpi} | Status: ${business.status}`,
          );
        }
      });
      return;
    }

    case "list-tools": {
      await withDatabase(config, async (db) => {
        const tools = listTools(db);
        for (const tool of tools) {
          console.log(
            `${tool.id} | ${tool.tool_name} | ${tool.category} | ${tool.status}${tool.business_id ? ` | ${tool.business_id}` : ""}`,
          );
        }
      });
      return;
    }

    case "create-run": {
      const businessId = parseNullableBusinessId(getFlag(args, "business"));
      const runType = getFlag(args, "run-type");
      const status = getFlag(args, "status") || "open";
      const notes = getFlag(args, "notes") || "";
      const completedAt = getFlag(args, "completed-at") || null;

      if (!runType) {
        throw new Error("Missing --run-type for create-run.");
      }

      const record = await withDatabase(config, async (db) => {
        assertBusinessExists(db, businessId);
        return createRun(db, {
          runType,
          businessId,
          status,
          notes,
          completedAt,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "log-decision": {
      const businessId = parseNullableBusinessId(getFlag(args, "business"));
      const title = getFlag(args, "title");
      const summary = getFlag(args, "summary");
      const rationale = getFlag(args, "rationale");
      const status = getFlag(args, "status") || "open";
      const authorityLevel = parseAuthorityLevel(getFlag(args, "authority"));

      if (!title || !summary || !rationale) {
        throw new Error("Missing --title, --summary, or --rationale for log-decision.");
      }

      const record = await withDatabase(config, async (db) => {
        assertBusinessExists(db, businessId);
        return createDecision(db, {
          businessId,
          title,
          summary,
          status,
          authorityLevel,
          rationale,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "daily-brief": {
      const brief = await withDatabase(config, async (db) => {
        return generateAndStoreDailyBrief(db);
      });

      console.log(brief);
      return;
    }

    default: {
      printHelp();
    }
  }
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown error.";
  console.error(message);
  process.exit(1);
});
