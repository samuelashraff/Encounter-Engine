"""The turn rules on their own (combat.py): who acts next, rounds, and numbering monsters."""
from combat import describe, free_number, step
from models.combat import BoardSnapshot, Combat, Ranked
from models.hit_points import HitPoints
from models.monsters import Monster
from models.tokens import MonsterToken, PlayerToken


def player(token_id):
    return PlayerToken(id=token_id, owner="m-" + token_id, name=token_id, x=0.5, y=0.5,
                       hp=HitPoints(current=0, max=10))  # 0 HP: still acts


def monster(token_id, hp=7, index="goblin", number=None):
    return MonsterToken(id=token_id, monster=Monster(index=index, name=index.title()), number=number,
                        x=0.5, y=0.5, hp=HitPoints(current=hp, max=7))


ORDER = [player("a"), monster("b"), monster("c", hp=0), player("d")]


def test_the_first_turn_goes_to_the_top_of_the_order():
    assert step(ORDER, None, 0) == ("a", 1)


def test_turns_move_down_the_order_skipping_monsters_that_are_down():
    assert step(ORDER, "a", 1) == ("b", 1)
    assert step(ORDER, "b", 1) == ("d", 1)  # c is down


def test_passing_the_end_starts_the_next_round():
    assert step(ORDER, "d", 1) == ("a", 2)


def test_going_back_returns_to_the_previous_round_but_never_before_the_first_turn():
    assert step(ORDER, "d", 2, forwards=False) == ("b", 2)
    assert step(ORDER, "a", 2, forwards=False) == ("d", 1)
    assert step(ORDER, "a", 1, forwards=False) == ("a", 1)


def test_one_lone_actor_takes_every_turn_and_nobody_means_no_turn():
    assert step([monster("x")], "x", 3) == ("x", 4)
    assert step([monster("x", hp=0)], None, 0) is None
    assert step([], None, 0) is None


def test_a_monster_without_hp_still_acts():
    no_hp = MonsterToken(id="x", monster=Monster(index="goblin", name="Goblin"), x=0.5, y=0.5)
    assert step([no_hp], None, 0) == ("x", 1)


def test_monsters_get_the_lowest_number_free_for_their_kind():
    tokens = [monster("a", number=1), monster("b", number=3), monster("c", index="orc", number=1), player("d")]
    assert free_number(tokens, "goblin") == 2
    assert free_number(tokens, "orc") == 2
    assert free_number(tokens, "aboleth") == 1


def test_tokens_without_an_initiative_are_listed_apart():
    ranked = [Ranked(token_id="d", initiative=15), Ranked(token_id="a", initiative=9)]
    described = describe(BoardSnapshot(combat=Combat(phase="rolling", round=0), ranked=ranked, tokens=ORDER))
    assert described.order == ["d", "a"] and described.unrolled == ["b", "c"]
    assert described.initiative == {"d": 15, "a": 9}
    assert describe(BoardSnapshot(combat=None, ranked=[], tokens=ORDER)) is None
