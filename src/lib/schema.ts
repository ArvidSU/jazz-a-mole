/**
 * Learn about schemas here:
 * https://jazz.tools/docs/svelte/schemas/covalues
 */

import { Group, co, z } from "jazz-tools";

/** The account profile is an app-specific per-user public `CoMap`
 *  where you can store top-level objects for that user */
export const JazzProfile = co.profile({
  firstName: z.string(),
});

export const Player = co.map({
  username: z.string(),
  score: z.number(),
  isActive: z.boolean(),
  online: z.boolean(),
  lastSeenAt: z.number(),
});

export const PlayerRecord = co.record(z.string(), Player);

export const GameLobby = co.map({
  players: PlayerRecord,
  activePlayerId: z.string().nullable(),
});

/** The account root is an app-specific per-user private `CoMap`. */
export const AccountRoot = co.map({
  lobbyId: z.string().nullable(),
  lobbyAliases: z.record(z.string(), z.string()),
});

export const JazzAccount = co
  .account({
    profile: JazzProfile,
    root: AccountRoot,
  })
  .withMigration(async (account) => {
    if (!account.$jazz.has("root")) {
      account.$jazz.set("root", {
        lobbyId: null,
        lobbyAliases: {},
      });
    } else if (account.root.$isLoaded && !account.root.$jazz.has("lobbyAliases")) {
      account.root.$jazz.set("lobbyAliases", {});
    }

    if (!account.$jazz.has("profile")) {
      const group = Group.create();
      group.addMember("everyone", "reader"); // The profile info is visible to everyone

      account.$jazz.set(
        "profile",
        JazzProfile.create(
          {
            name: "",
            firstName: "",
          },
          group,
        ),
      );
    }
  });
