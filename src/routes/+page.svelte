<script lang="ts">
  import { onMount } from "svelte";
  import { AccountCoState, CoState, usePasskeyAuth } from "jazz-tools/svelte";
  import { GameLobby, JazzAccount, Player, PlayerRecord } from "$lib/schema";
  import { Group, co } from "jazz-tools";

  const appName = "Jazz A Mole";
  const LOBBY_STORAGE_KEY = "jazz-a-mole:lobby-id";
  const ONLINE_STALE_MS = 4000;
  const CO_VALUE_ID_PREFIX = "co_z";

  const account = new AccountCoState(JazzAccount, {
    resolve: {
      profile: true,
      root: true,
    },
  });

  const auth = $derived(
    usePasskeyAuth({
      appName,
    }),
  );

  const me = $derived(account.current);
  const isAuthenticated = $derived(auth.state === "signedIn");

  let signUpUsername = $state("");
  let lobbyId = $state(null as string | null);
  let lobbyQuery = $state(null as string | null);
  let shareLobbyStatus = $state<"idle" | "copied" | "error">("idle");
  const lobbyState = new CoState(GameLobby, () => lobbyId, {
    resolve: {
      players: true,
    },
  });
  const lobby = $derived(lobbyState.current);

  let initializedForAccountId = $state(null as string | null);

  function isLoadedPlayer(
    maybePlayer: unknown,
  ): maybePlayer is co.loaded<typeof Player> {
    return (
      typeof maybePlayer === "object" &&
      maybePlayer !== null &&
      "$isLoaded" in maybePlayer &&
      (maybePlayer as { $isLoaded: boolean }).$isLoaded
    );
  }

  const players = $derived.by(() => {
    if (!lobby.$isLoaded) return [];

    const now = Date.now();

    return Object.keys(lobby.players)
      .map((id) => {
        const row = lobby.players[id];

        if (!isLoadedPlayer(row)) return null;
        if (!row.online) return null;
        if (now - row.lastSeenAt > ONLINE_STALE_MS) return null;

        return {
          id,
          username: row.username,
          score: row.score,
          isActive: row.isActive,
        };
      })
      .filter((row): row is { id: string; username: string; score: number; isActive: boolean } => !!row)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.username.localeCompare(b.username);
      });
  });

  const myPlayerId = $derived(me.$isLoaded ? me.$jazz.id : null);

  function chooseUsername() {
    if (!me.$isLoaded) return "Player";

    const fromName = me.profile.name.trim();
    if (fromName) return fromName;

    const fromProfile = me.profile.firstName.trim();
    if (fromProfile) return fromProfile;

    return "Player";
  }

  function normalizeLobbyAlias(rawAlias: string): string {
    return rawAlias.trim().toLowerCase();
  }

  function parseLobbyToken(token: string): { alias: string | null; id: string | null } {
    if (isCoValueId(token)) {
      return { alias: null, id: token };
    }

    const separatorIndex = token.lastIndexOf("~");
    if (separatorIndex === -1) {
      return { alias: normalizeLobbyAlias(token), id: null };
    }

    const alias = normalizeLobbyAlias(token.slice(0, separatorIndex));
    const maybeId = token.slice(separatorIndex + 1);
    return { alias, id: isCoValueId(maybeId) ? maybeId : null };
  }

  function buildLobbyToken(alias: string | null, id: string): string {
    return alias ? `${alias}~${id}` : id;
  }

  function setLobbyId(nextLobbyId: string, nextLobbyQuery: string = nextLobbyId) {
    lobbyId = nextLobbyId;
    lobbyQuery = nextLobbyQuery;

    if (me.$isLoaded && me.root.lobbyId !== nextLobbyId) {
      me.root.$jazz.set("lobbyId", nextLobbyId);
    }

    localStorage.setItem(LOBBY_STORAGE_KEY, nextLobbyId);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("lobby", nextLobbyQuery);
    window.history.replaceState({}, "", nextUrl);
  }

  function getMappedLobbyId(alias: string): string | null {
    if (!me.$isLoaded) return null;

    const aliases = me.root.lobbyAliases ?? {};
    const mappedLobbyId = aliases[alias];
    return isCoValueId(mappedLobbyId) ? mappedLobbyId : null;
  }

  function rememberLobbyAlias(alias: string, resolvedLobbyId: string) {
    if (!me.$isLoaded) return;

    const aliases = me.root.lobbyAliases ?? {};
    if (aliases[alias] === resolvedLobbyId) return;
    me.root.$jazz.set("lobbyAliases", {
      ...aliases,
      [alias]: resolvedLobbyId,
    });
  }

  function isCoValueId(maybeId: string | null): maybeId is `co_z${string}` {
    return typeof maybeId === "string" && maybeId.startsWith(CO_VALUE_ID_PREFIX);
  }

  async function createLobby() {
    const group = Group.create();
    group.addMember("everyone", "writer");

    const playersRecord = PlayerRecord.create({}, group);
    const createdLobby = GameLobby.create(
      {
        players: playersRecord,
        activePlayerId: null,
      },
      group,
    );

    return createdLobby.$jazz.id;
  }

  async function initializeLobby() {
    if (!me.$isLoaded || !isAuthenticated) return;

    const accountId = me.$jazz.id;
    if (initializedForAccountId === accountId) return;

    const fromUrl = new URL(window.location.href).searchParams.get("lobby");
    const fromStorage = localStorage.getItem(LOBBY_STORAGE_KEY);
    const fromAccount = me.root.lobbyId;

    let nextLobbyId: string;
    let nextLobbyQuery: string;
    if (fromUrl) {
      const parsed = parseLobbyToken(fromUrl);
      if (parsed.id) {
        nextLobbyId = parsed.id;
        nextLobbyQuery = buildLobbyToken(parsed.alias, parsed.id);
        if (parsed.alias) rememberLobbyAlias(parsed.alias, parsed.id);
      } else {
        const alias = parsed.alias ?? normalizeLobbyAlias(fromUrl);
        const mappedLobbyId = getMappedLobbyId(alias);
        nextLobbyId = mappedLobbyId ?? (await createLobby());
        rememberLobbyAlias(alias, nextLobbyId);
        nextLobbyQuery = buildLobbyToken(alias, nextLobbyId);
      }
    } else if (isCoValueId(fromStorage)) {
      nextLobbyId = fromStorage;
      nextLobbyQuery = nextLobbyId;
    } else if (isCoValueId(fromAccount)) {
      nextLobbyId = fromAccount;
      nextLobbyQuery = nextLobbyId;
    } else {
      nextLobbyId = await createLobby();
      nextLobbyQuery = nextLobbyId;
    }

    setLobbyId(nextLobbyId, nextLobbyQuery);
    initializedForAccountId = accountId;
  }

  function removeCurrentPlayer() {
    if (!lobby.$isLoaded || !myPlayerId) return;

    if (lobby.activePlayerId === myPlayerId) {
      lobby.$jazz.set("activePlayerId", null);
    }

    const row = lobby.players[myPlayerId];
    if (isLoadedPlayer(row)) {
      lobby.players.$jazz.delete(myPlayerId);
    }
  }

  async function handleSignUp() {
    const username = signUpUsername.trim() || "Player";
    await auth.current.signUp(username);
  }

  async function handleLogIn() {
    await auth.current.logIn();
  }

  function handleLogOut() {
    removeCurrentPlayer();
    account.logOut();
  }

  async function handleShareLobby() {
    const shareLobbyQuery =
      lobbyQuery ?? lobbyId ?? new URL(window.location.href).searchParams.get("lobby");
    if (!shareLobbyQuery) return;

    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set("lobby", shareLobbyQuery);

    try {
      await navigator.clipboard.writeText(shareUrl.toString());
      shareLobbyStatus = "copied";
    } catch {
      shareLobbyStatus = "error";
    }

    window.setTimeout(() => {
      shareLobbyStatus = "idle";
    }, 2000);
  }

  function togglePlayer(playerId: string, checked: boolean) {
    if (!lobby.$isLoaded) return;

    const nextActiveId = checked ? playerId : null;
    lobby.$jazz.set("activePlayerId", nextActiveId);

    for (const id of Object.keys(lobby.players)) {
      const row = lobby.players[id];
      if (!isLoadedPlayer(row)) continue;

      const shouldBeActive = nextActiveId === id;
      if (row.isActive !== shouldBeActive) {
        row.$jazz.set("isActive", shouldBeActive);
      }
    }
  }

  function upsertCurrentPlayerPresence() {
    if (!isAuthenticated || !me.$isLoaded || !lobby.$isLoaded || !myPlayerId) return;

    const username = chooseUsername();
    const existing = lobby.players[myPlayerId];

    if (!isLoadedPlayer(existing)) {
      lobby.players.$jazz.set(
        myPlayerId,
        Player.create(
          {
            username,
            score: 0,
            isActive: false,
            online: true,
            lastSeenAt: Date.now(),
          },
          lobby.$jazz.owner,
        ),
      );
      return;
    }

    if (existing.username !== username) existing.$jazz.set("username", username);
    if (!existing.online) existing.$jazz.set("online", true);
    existing.$jazz.set("lastSeenAt", Date.now());
  }

  onMount(() => {
    const onBeforeUnload = () => {
      removeCurrentPlayer();
    };
    const presenceInterval = window.setInterval(() => {
      upsertCurrentPlayerPresence();
    }, 1000);
    const scoreInterval = window.setInterval(() => {
      if (!lobby.$isLoaded || !lobby.activePlayerId || !myPlayerId) return;
      if (lobby.activePlayerId !== myPlayerId) return;

      const activeRow = lobby.players[lobby.activePlayerId];
      if (!isLoadedPlayer(activeRow)) return;

      activeRow.$jazz.set("score", activeRow.score + 1);
    }, 1000);

    window.addEventListener("beforeunload", onBeforeUnload);
    upsertCurrentPlayerPresence();

    return () => {
      window.clearInterval(presenceInterval);
      window.clearInterval(scoreInterval);
      window.removeEventListener("beforeunload", onBeforeUnload);
      removeCurrentPlayer();
    };
  });

  $effect(() => {
    if (!isAuthenticated) {
      lobbyId = null;
      lobbyQuery = null;
      initializedForAccountId = null;
      return;
    }

    if (!me.$isLoaded) return;

    void initializeLobby();
  });

  $effect(() => {
    if (!lobby.$isLoaded) return;

    const activeId = lobby.activePlayerId;

    for (const id of Object.keys(lobby.players)) {
      const row = lobby.players[id];
      if (!isLoadedPlayer(row)) continue;

      const shouldBeActive = activeId === id;
      if (row.isActive !== shouldBeActive) {
        row.$jazz.set("isActive", shouldBeActive);
      }
    }
  });

</script>

{#if !isAuthenticated}
  <section class="mx-auto w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
    <h1 class="text-2xl font-bold">Jazz A Mole</h1>
    <p class="mt-2 text-sm text-stone-600">Sign up or log in to join the live scoreboard.</p>

    <label for="username" class="mt-4 block text-sm font-medium text-stone-700">Username</label>
    <input
      id="username"
      type="text"
      class="mt-1 w-full rounded-md border border-stone-300 px-3 py-2"
      placeholder="Player name"
      bind:value={signUpUsername}
    />

    <div class="mt-4 flex gap-2">
      <button
        type="button"
        class="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white"
        onclick={handleSignUp}
      >
        Sign up
      </button>
      <button
        type="button"
        class="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-900"
        onclick={handleLogIn}
      >
        Log in
      </button>
    </div>
  </section>
{:else}
  <section class="space-y-4">
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold">Jazz A Mole</h1>
        <p class="text-sm text-stone-600">Logged in as {me.$isLoaded ? chooseUsername() : "..."}</p>
        {#if lobbyQuery}
          <p class="text-xs text-stone-500">Lobby: {parseLobbyToken(lobbyQuery).alias ?? lobbyQuery}</p>
        {/if}
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-900"
          onclick={handleShareLobby}
          disabled={!lobbyQuery && !lobbyId}
        >
          Share lobby
        </button>
        <button
          type="button"
          class="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-900"
          onclick={handleLogOut}
        >
          Log out
        </button>
      </div>
    </div>
    {#if shareLobbyStatus === "copied"}
      <p class="text-xs text-emerald-600">Lobby link copied.</p>
    {:else if shareLobbyStatus === "error"}
      <p class="text-xs text-rose-600">Could not copy lobby link.</p>
    {/if}

    <div class="overflow-hidden rounded-xl border border-stone-200 bg-white">
      <table class="min-w-full divide-y divide-stone-200 text-sm">
        <thead class="bg-stone-50">
          <tr>
            <th class="px-4 py-3 text-left font-semibold text-stone-700">Username</th>
            <th class="px-4 py-3 text-left font-semibold text-stone-700">Score</th>
            <th class="px-4 py-3 text-left font-semibold text-stone-700">Toggle</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-stone-100">
          {#if players.length === 0}
            <tr>
              <td class="px-4 py-6 text-stone-500" colspan="3">No players online.</td>
            </tr>
          {:else}
            {#each players as player (player.id)}
              <tr class={player.id === myPlayerId ? "bg-green-50" : ""}>
                <td class="px-4 py-3">{player.username}</td>
                <td class="px-4 py-3">{player.score}</td>
                <td class="px-4 py-3">
                  <label class="inline-flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      class="peer sr-only"
                      checked={player.isActive}
                      onchange={(event) =>
                        togglePlayer(player.id, (event.currentTarget as HTMLInputElement).checked)}
                    />
                    <span
                      class="h-6 w-11 rounded-full bg-stone-300 transition peer-checked:bg-emerald-500"
                    ></span>
                  </label>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>
  </section>
{/if}
