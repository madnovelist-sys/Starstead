"""Cottage cooking and its inventory and skill effects."""

import os
import unittest
from concurrent.futures import ThreadPoolExecutor

from helpers import ActionError, Household
from starstead import content as C
from starstead import world as W
from starstead.store import open_store


class CookingTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.addCleanup(self.h.close)
        self.pete = self.h.setup()
        self.h.act("Pete", "play_start")

    def ingredients(self, **items):
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            p["inv"].update(items)
            W.save_player(self.h.st, self.pete, p)

    def power(self):
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["objects"]["solar"]["powered"] = True
            W.save_world(self.h.st, w)

    def move(self, x, y):
        self.h.act("Pete", "g_pos", x=x, y=y)

    def cottage(self):
        self.move(320, 362)
        self.h.act("Pete", "g_travel", exit="cottage_door")

    def stove(self):
        self.cottage()
        self.move(483, 129)

    def get_player(self, who="Pete"):
        return self.h.act(who, "g_world")["player"]

    def cook(self, recipe="garden_stew"):
        return self.h.act("Pete", "g_cook", recipe=recipe)["result"]

    def eat(self, item="garden_stew"):
        return self.h.act("Pete", "g_eat", item=item)["result"]

    def test_requires_power_and_a_nearby_stove(self):
        self.ingredients(sunroot=2, glassbean=1)
        with self.assertRaisesRegex(ActionError, "stove"):
            self.cook()
        self.cottage()
        with self.assertRaisesRegex(ActionError, "stove"):
            self.cook()
        self.move(483, 129)
        with self.assertRaisesRegex(ActionError, "solar"):
            self.cook()
        self.assertEqual(self.get_player()["inv"], {"sunroot": 2, "glassbean": 1})

    def test_valid_recipes_use_all_four_garden_crops_and_log_first_cook(self):
        self.stove()
        self.power()
        self.ingredients(sunroot=3, glassbean=1, emberpepper=1, moongrain=2, amberfruit=1)
        for recipe in ("garden_stew", "emberpepper_hash", "berry_porridge"):
            with self.subTest(recipe=recipe):
                self.assertEqual(self.cook(recipe)["item"], recipe)
        self.assertEqual(self.get_player()["inv"], {"garden_stew": 1, "emberpepper_hash": 1, "berry_porridge": 1})
        self.assertGreater(self.get_player()["xp"]["crafting"], 0)
        events = self.h.act("Pete", "events")["events"]
        self.assertTrue(any("first garden stew" in str(event) for event in events))

    def test_missing_or_invalid_recipe_spends_nothing_and_keeps_chest_private(self):
        self.stove()
        self.power()
        self.ingredients(sunroot=2)
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["chest"] = {"glassbean": 1}
            W.save_world(self.h.st, w)
        for recipe in (None, [], "chair"):
            with self.subTest(recipe=recipe), self.assertRaisesRegex(ActionError, "recipe"):
                self.cook(recipe)
        with self.assertRaisesRegex(ActionError, "glassbean"):
            self.cook()
        self.assertEqual(self.get_player()["inv"], {"sunroot": 2})
        self.assertEqual(self.h.act("Pete", "g_world")["result"]["world"]["chest"], {"glassbean": 1})

    def test_concurrent_cooks_cannot_spend_the_same_ingredients(self):
        self.stove()
        self.power()
        self.ingredients(sunroot=2, glassbean=1)

        def attempt():
            try:
                return self.cook()["item"]
            except ActionError:
                return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            result = list(pool.map(lambda _: attempt(), range(2)))
        self.assertEqual(result.count("garden_stew"), 1)
        self.assertEqual(self.get_player()["inv"], {"garden_stew": 1})

    def test_meals_can_be_gifted_and_eaten_by_another_player(self):
        self.stove()
        self.power()
        self.ingredients(sunroot=2, glassbean=1)
        self.cook()
        ada = self.h.add("Ada")
        self.h.act("Pete", "g_gift", to=ada, items={"garden_stew": 1})
        self.assertNotIn("garden_stew", self.get_player()["inv"])
        with self.assertRaisesRegex(ActionError, "session"):
            self.h.act("Ada", "g_eat", item="garden_stew")
        self.h.act("Ada", "play_start")
        meal = self.h.act("Ada", "g_eat", item="garden_stew")["result"]["meal"]
        self.assertEqual(meal, {"item": "garden_stew", "left": 20})
        self.assertNotIn("garden_stew", self.get_player("Ada")["inv"])

    def test_eating_needs_a_meal_and_an_active_session_and_cannot_stack(self):
        self.ingredients(emberpepper_hash=1, garden_stew=1, wood=1)
        self.h.act("Pete", "play_stop")
        with self.assertRaisesRegex(ActionError, "session"):
            self.eat()
        self.h.act("Pete", "play_start")
        for invalid in ("wood", "berry_porridge"):
            with self.subTest(invalid=invalid), self.assertRaises(ActionError):
                self.eat(invalid)
        self.eat()
        with self.assertRaisesRegex(ActionError, "bonus"):
            self.eat("emberpepper_hash")
        self.assertEqual(self.get_player()["inv"], {"emberpepper_hash": 1, "wood": 1})

    def test_allowance_targets_one_skill_and_credits_the_last_fraction_once(self):
        self.ingredients(emberpepper_hash=1, garden_stew=1)
        self.eat("emberpepper_hash")
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            p["rested"] = {"day": p["daily"]["day"], "bonus": 0.1}
            W.gain(p, "foraging", 10, "test-gather")
            self.assertEqual(p["meal"]["left"], 20)
            self.assertEqual(p["xp"]["foraging"], 11)
            W.gain(p, "restoration", 19.25, "test-fix")
            self.assertEqual(p["meal"]["left"], 0.75)
            self.assertAlmostEqual(p["xp"]["restoration"], 25.99, places=2)
            W.gain(p, "restoration", 2, "test-clean")
            self.assertNotIn("meal", p)
            self.assertAlmostEqual(p["xp"]["restoration"], 28.38, places=2)
            W.save_player(self.h.st, self.pete, p)
        self.assertEqual(self.eat("garden_stew")["meal"]["left"], 20)

    def test_meal_bonus_survives_restart_and_boosts_a_real_gather(self):
        self.ingredients(garden_stew=1)
        self.eat()
        self.h.act("Pete", "play_stop")
        self.h.st.db.close()
        self.h.clock.advance(3600)
        self.h.st = open_store(os.path.join(self.h.dir.name, "t.sqlite3"), self.h.clock)
        self.h.act("Pete", "play_start")
        before = self.get_player()["xp"]["foraging"]
        self.move(*C.OBJECTS["salvage"]["anchor"])
        self.h.act("Pete", "g_gather", node="salvage")
        self.assertEqual(self.get_player()["meal"]["left"], 16)
        self.assertEqual(self.get_player()["xp"]["foraging"] - before, 5)

    def test_meal_awards_full_bonus_across_small_cleaning_strokes(self):
        self.ingredients(emberpepper_hash=1)
        self.eat("emberpepper_hash")
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            for n in range(2000):
                # Each diminishing stroke contributes one hundredth of a base XP.
                W.gain(p, "restoration", 0.01 * (1 + n / 8), "clean")
            self.assertEqual(p["xp"]["restoration"], 25)
            self.assertNotIn("meal", p)
