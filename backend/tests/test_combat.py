"""Initiative and turn order (#27): starting combat, filling in initiatives, turns and rounds,
and what players may see and do. (The turn rules on their own: test_combat_rules.py.)"""
from types import SimpleNamespace

from tests.helpers import PLAYER_HP, error


async def join_as(new_player, code: str, name: str):
    """A player who joins the session as `name`: (player, their token)."""
    player = await new_player()
    await player.join(code)
    you = (await player.call("choose_role", {"role": "player", "name": name, **PLAYER_HP}))["you"]
    token = next(t for t in (await player.join(code))["tokens"] if t.get("owner") == you["id"])
    return player, token


async def set_up_table(new_player):
    """A DM with two goblins on the board, and two players, Thorin and Mira."""
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    goblin1, goblin2 = await dm.add_goblin(0.5, 0.5), await dm.add_goblin(2.5, 0.5)
    thorin, thorins = await join_as(new_player, code, "Thorin")
    mira, miras = await join_as(new_player, code, "Mira")
    return SimpleNamespace(dm=dm, code=code, goblin1=goblin1["id"], goblin2=goblin2["id"],
                           thorin=thorin, thorins=thorins["id"], mira=mira, miras=miras["id"])


async def combat_seen_by(player, code: str) -> dict | None:
    """The combat as this player sees it right now (from rejoining, which changes nothing)."""
    return (await player.join(code))["combat"]


async def ok(player, event: str, data: dict | None = None):
    ack = await player.call(event, data)
    assert ack["ok"], ack


async def set_initiatives(dm, initiatives: dict[str, int]):
    for token_id, initiative in initiatives.items():
        await ok(dm, "set_initiative", {"token_id": token_id, "initiative": initiative})


async def turn(t) -> tuple[str, int]:
    combat = await combat_seen_by(t.dm, t.code)
    return combat["turn"], combat["round"]


# --- starting combat and rolling initiative ---------------------------------------------------

async def test_the_dm_starts_combat_and_everyone_joins_it_unrolled(new_player):
    t = await set_up_table(new_player)
    assert await combat_seen_by(t.thorin, t.code) is None

    assert await t.thorin.call("start_combat") == error("only_dm_runs_combat")
    await ok(t.dm, "start_combat")

    combat = (await t.thorin.wait_for("combat_changed"))["combat"]
    assert (combat["phase"], combat["round"], combat["turn"], combat["order"]) == ("rolling", 0, None, [])
    assert set(combat["unrolled"]) == {t.goblin1, t.goblin2, t.thorins, t.miras}
    assert await t.dm.call("start_combat") == error("combat_in_progress")


async def test_players_set_their_own_initiative_and_the_dm_anyones(new_player):
    t = await set_up_table(new_player)
    assert await t.dm.call("set_initiative", {"token_id": t.goblin1, "initiative": 12}) == error("no_combat")
    await ok(t.dm, "start_combat")

    await ok(t.thorin, "set_initiative", {"token_id": t.thorins, "initiative": 15})
    assert await t.thorin.call("set_initiative", {"token_id": t.miras, "initiative": 20}) == error("own_initiative_only")
    assert await t.thorin.call("set_initiative", {"token_id": t.goblin1, "initiative": 1}) == error("own_initiative_only")
    await set_initiatives(t.dm, {t.goblin1: 12, t.miras: 18})

    seen_by_dm = await combat_seen_by(t.dm, t.code)
    assert seen_by_dm["order"] == [t.miras, t.thorins, t.goblin1]
    assert seen_by_dm["unrolled"] == [t.goblin2]
    assert seen_by_dm["initiative"] == {t.miras: 18, t.thorins: 15, t.goblin1: 12}

    # Players see the same order, but not monsters' numbers.
    seen_by_player = await combat_seen_by(t.mira, t.code)
    assert seen_by_player["order"] == seen_by_dm["order"]
    assert seen_by_player["initiative"] == {t.miras: 18, t.thorins: 15}

    await ok(t.thorin, "set_initiative", {"token_id": t.thorins, "initiative": None})  # cleared
    assert t.thorins in (await combat_seen_by(t.dm, t.code))["unrolled"]


async def test_combat_begins_once_someone_can_act(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    assert await t.dm.call("begin_combat") == error("no_one_can_act")  # no initiatives yet

    await set_initiatives(t.dm, {t.goblin1: 20})
    await ok(t.dm, "change_hp", {"token_id": t.goblin1, "delta": -7})  # down
    assert await t.dm.call("begin_combat") == error("no_one_can_act")

    assert await t.thorin.call("begin_combat") == error("only_dm_runs_combat")
    await set_initiatives(t.dm, {t.thorins: 3})
    await ok(t.dm, "begin_combat")
    assert await turn(t) == (t.thorins, 1)
    assert await t.dm.call("begin_combat") == error("combat_in_progress")


# --- turns ---------------------------------------------------------------------------------

async def test_turns_go_round_skipping_monsters_that_are_down(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.thorins: 15, t.goblin1: 12, t.goblin2: 8})
    assert await t.dm.call("next_turn", {"from_token_id": None}) == error("turns_not_started")
    await ok(t.dm, "begin_combat")
    assert await turn(t) == (t.miras, 1)

    await ok(t.dm, "change_hp", {"token_id": t.goblin1, "delta": -7})  # down: skipped from now on
    for expected in [(t.thorins, 1), (t.goblin2, 1), (t.miras, 2)]:
        await ok(t.dm, "next_turn", {"from_token_id": (await turn(t))[0]})
        assert await turn(t) == expected

    # Back goes the other way, into the previous round, but never before the first turn.
    for expected in [(t.goblin2, 1), (t.thorins, 1), (t.miras, 1), (t.miras, 1)]:
        await ok(t.dm, "previous_turn", {"from_token_id": (await turn(t))[0]})
        assert await turn(t) == expected


async def test_players_can_end_their_own_turn_only(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.thorins: 15})
    await ok(t.dm, "begin_combat")

    assert await t.thorin.call("next_turn", {"from_token_id": t.miras}) == error("not_your_turn")
    await ok(t.mira, "next_turn", {"from_token_id": t.miras})  # "End my turn"
    assert await turn(t) == (t.thorins, 1)
    assert await t.thorin.call("previous_turn", {"from_token_id": t.thorins}) == error("only_dm_runs_combat")


async def test_a_turn_is_only_moved_on_once_when_two_people_click_at_once(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.thorins: 15, t.goblin1: 12})
    await ok(t.dm, "begin_combat")

    await ok(t.mira, "next_turn", {"from_token_id": t.miras})  # Mira ends her turn...
    # ...as the DM clicks Next turn for it too: that click mustn't skip Thorin's turn.
    assert await t.dm.call("next_turn", {"from_token_id": t.miras}) == error("turn_changed")
    assert await turn(t) == (t.thorins, 1)


async def test_the_dm_orders_ties(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.goblin1: 12, t.goblin2: 12})
    assert (await combat_seen_by(t.dm, t.code))["order"] == [t.miras, t.goblin1, t.goblin2]  # placed first

    await ok(t.dm, "move_in_order", {"token_id": t.goblin2, "direction": "up"})
    assert (await combat_seen_by(t.dm, t.code))["order"] == [t.miras, t.goblin2, t.goblin1]
    await ok(t.dm, "move_in_order", {"token_id": t.goblin2, "direction": "down"})
    assert (await combat_seen_by(t.dm, t.code))["order"] == [t.miras, t.goblin1, t.goblin2]

    assert await t.dm.call("move_in_order", {"token_id": t.goblin1, "direction": "up"}) == error("not_tied")
    assert await t.dm.call("move_in_order", {"token_id": t.thorins, "direction": "up"}) == error("not_tied")
    assert await t.mira.call("move_in_order", {"token_id": t.miras, "direction": "down"}) == error("only_dm_runs_combat")


# --- tokens coming and going during combat ------------------------------------------------------

async def test_tokens_added_during_combat_join_it_unrolled(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")

    goblin3 = await t.dm.add_goblin(4.5, 0.5)
    assert goblin3["number"] == 3
    newcomer, newcomers = await join_as(new_player, t.code, "Bryn")
    unrolled = (await combat_seen_by(newcomer, t.code))["unrolled"]
    assert goblin3["id"] in unrolled and newcomers["id"] in unrolled


async def test_removing_the_token_whose_turn_it_is_passes_the_turn_on(new_player):
    t = await set_up_table(new_player)
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.goblin1: 12})
    await ok(t.dm, "begin_combat")

    await ok(t.dm, "remove_token", {"token_id": t.miras})
    assert await turn(t) == (t.goblin1, 1)
    combat = await combat_seen_by(t.thorin, t.code)
    assert t.miras not in combat["order"] + combat["unrolled"]

    await ok(t.dm, "remove_token", {"token_id": t.goblin1})  # nobody else can act now
    assert await turn(t) == (None, 1)
    await set_initiatives(t.dm, {t.thorins: 9})
    await ok(t.dm, "next_turn", {"from_token_id": None})  # turns pick up again
    assert await turn(t) == (t.thorins, 1)


# --- ending combat -------------------------------------------------------------------------

async def test_ending_combat_clears_it(new_player):
    t = await set_up_table(new_player)
    assert await t.dm.call("end_combat") == error("no_combat")
    await ok(t.dm, "start_combat")
    await set_initiatives(t.dm, {t.miras: 18, t.goblin1: 12})
    await ok(t.dm, "begin_combat")

    assert await t.mira.call("end_combat") == error("only_dm_runs_combat")
    await ok(t.dm, "end_combat")
    assert (await t.thorin.wait_for("combat_changed", count=5))["combat"] is None
    assert await combat_seen_by(t.thorin, t.code) is None

    await ok(t.dm, "start_combat")  # the next fight starts from scratch
    combat = await combat_seen_by(t.dm, t.code)
    assert combat["order"] == [] and len(combat["unrolled"]) == 4


# --- numbered monsters ---------------------------------------------------------------------

async def test_monsters_are_numbered_per_kind(new_player):
    dm = await new_player(account=True)
    await dm.create_as_dm()
    first, second = await dm.add_goblin(0.5, 0.5), await dm.add_goblin(2.5, 0.5)
    aboleth = (await dm.call("add_token", {"monster_index": "aboleth", "x": 6, "y": 6}))["token"]
    assert (first["number"], second["number"], aboleth["number"]) == (1, 2, 1)

    await ok(dm, "remove_token", {"token_id": first["id"]})
    assert (await dm.add_goblin(4.5, 0.5))["number"] == 1  # the lowest number that's free

    # Loading a saved encounter numbers its monsters afresh.
    await ok(dm, "save_encounter", {"name": "Ambush"})
    encounter = (await dm.call("list_encounters"))["encounters"][0]
    code = await dm.create_as_dm("Next night")
    await ok(dm, "load_encounter", {"encounter_id": encounter["id"]})
    numbers = sorted((t["monster"]["index"], t["number"]) for t in (await dm.join(code))["tokens"])
    assert numbers == [("aboleth", 1), ("goblin", 1), ("goblin", 2)]
