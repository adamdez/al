import { loadDesktopCompanionConfig } from "./config.js";
import { runCodexLocalTask } from "./codexRunner.js";
import { loadPathRegistry } from "./pathRegistry.js";
import { sendRelayHeartbeat, pollRelayOnce, runRelayLoop } from "./relay.js";
import { createDesktopCompanionServer } from "./server.js";
import { runDesktopSelfTest } from "./selfTest.js";

function printHelp(): void {
  console.log(`AL desktop companion commands

  health
  self-test
  codex-self-test
  relay-heartbeat
  relay-poll-once
  relay-loop
  serve
`);
}

async function run(): Promise<void> {
  const command = process.argv[2] || "help";
  const config = loadDesktopCompanionConfig();
  const registry = await loadPathRegistry(config.pathRegistryFile);

  switch (command) {
    case "health": {
      console.log(
        JSON.stringify(
          {
            ok: true,
            companionId: config.companionId,
            relayApiBase: config.relayApiBase,
            relayConfigured: Boolean(config.remoteBridgeSecret),
            pathRegistryFile: config.pathRegistryFile,
            outputRoot: config.outputRoot,
            codexOutputRoot: config.codexOutputRoot,
            jobLedgerRoot: config.jobLedgerRoot,
            pollIntervalMs: config.pollIntervalMs,
            codexCommand: config.codexCommand,
            codexModel: config.codexModel,
          },
          null,
          2,
        ),
      );
      return;
    }
    case "self-test": {
      const result = await runDesktopSelfTest(config, registry);
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    case "codex-self-test": {
      const result = await runCodexLocalTask({
        requestId: "local-codex-self-test",
        requestName: "codex_local_task",
        requestInput: {
          workspace: "al",
          prompt: "Reply exactly: AL Codex desktop companion self-test passed.",
        },
        config,
        registry,
      });
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    case "relay-heartbeat": {
      const result = await sendRelayHeartbeat(config);
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    case "relay-poll-once": {
      const result = await pollRelayOnce(config, registry);
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    case "relay-loop": {
      console.log(
        `AL desktop companion relay loop starting for ${config.companionId}. Polling every ${config.pollIntervalMs}ms.`,
      );
      await runRelayLoop(config, registry);
      return;
    }
    case "serve": {
      const server = createDesktopCompanionServer(config, registry);
      server.listen(config.port, "127.0.0.1", () => {
        console.log(
          `AL desktop companion listening on http://127.0.0.1:${config.port} as ${config.companionId}`,
        );
      });
      return;
    }
    default: {
      printHelp();
    }
  }
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown desktop companion error.";
  console.error(message);
  process.exitCode = 1;
});
