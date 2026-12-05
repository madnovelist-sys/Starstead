"""Crafting stations and personal restoration tools through real game actions."""

import os
import unittest
from concurrent.futures import ThreadPoolExecutor

from helpers import ActionError, Household
from starstead import content as C
from starstead import world as W
from starstead.store import open_store


class WorkshopTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.addCleanup(self.h.close)
        self.pete = self.h.setup()
        self.h.act("Pete", "play_start")

    def state(self, who="Pete"):
        return self.h.act(who, "g_world")

    def move(self, x, y, who="Pete"):
        self.h.act(who, "g_pos", x=x, y=y)

    def supply(self, **items):
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            p["inv"].update(items)
            W.save_player(self.h.st, self.pete, p)

    def bench(self, who="Pete"):
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["objects"]["workbench"]["restored"] = True
            W.save_world(self.h.st, w)
        self.move(230, 582, who)

    def clean(self, sid, tool, only=None):
        cells = C.initial_cells(sid)
        changes = [[i, 0] for i, v in enumerate(cells) if v][:only]
        for start in range(0, len(changes), 1000):
            self.h.act("Pete", "g_clean", sid=sid, tool=tool, cells=changes[start:start + 1000])

    def tool(self, key):
        return self.state()["player"]["toolCondition"][key]

    def test_full_material_chain_uses_the_placed_loom(self):
        self.bench()
        self.supply(wood=1, fiber=2)
        self.h.act("Pete", "g_craft", recipe="planks")
        self.h.act("Pete", "g_craft", recipe="cord")
        self.h.act("Pete", "g_craft", recipe="cord")
        self.h.act("Pete", "g_craft", recipe="loom")
        pid = self.h.act("Pete", "g_place", item="loom", x=615, y=655)["result"]["id"]
        with self.assertRaisesRegex(ActionError, "loom"):
            self.h.act("Pete", "g_craft", recipe="woven_cloth")
        with self.assertRaisesRegex(ActionError, "Walk"):
            self.h.act("Pete", "g_craft", recipe="woven_cloth", station=pid)
        self.move(615, 710)
        self.h.act("Pete", "g_craft", recipe="woven_cloth", station=pid)
        self.assertEqual(self.state()["player"]["inv"], {"woven_cloth": 1, "cord": 1})

    def test_station_cannot_replace_the_bench_or_take_a_recipe_it_does_not_support(self):
        self.bench()
        self.supply(bench=1, loom=1, cord=2, wood=2)
        bench = self.h.act("Pete", "g_place", item="bench", x=600, y=620)["result"]["id"]
        loom = self.h.act("Pete", "g_place", item="loom", x=670, y=705)["result"]["id"]
        self.move(650, 690)
        with self.assertRaisesRegex(ActionError, "loom"):
            self.h.act("Pete", "g_craft", recipe="woven_cloth", station=bench)
        with self.assertRaisesRegex(ActionError, "workbench"):
            self.h.act("Pete", "g_craft", recipe="planks", station=loom)
        self.assertEqual(self.state()["player"]["inv"], {"cord": 2, "wood": 2})

    def test_household_member_can_use_loom_with_permitted_chest_materials(self):
        ada = self.h.add("Ada")
        self.h.act("Ada", "play_start")
        self.supply(loom=1)
        pid = self.h.act("Pete", "g_place", item="loom", x=615, y=655)["result"]["id"]
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["chest"] = {"cord": 2}
            W.save_world(self.h.st, w)
        self.h.act("Pete", "member_update", id=ada, chest_take=False)
        self.move(615, 710, "Ada")
        self.assertFalse(self.state("Ada")["player"]["canTakeChest"])
        with self.assertRaisesRegex(ActionError, "cord"):
            self.h.act("Ada", "g_craft", recipe="woven_cloth", station=pid)
        self.assertEqual(self.state()["result"]["world"]["chest"], {"cord": 2})
        self.h.act("Pete", "member_update", id=ada, chest_take=True)
        self.assertTrue(self.state("Ada")["player"]["canTakeChest"])
        self.h.act("Ada", "g_craft", recipe="woven_cloth", station=pid)
        self.assertEqual(self.state("Ada")["player"]["inv"], {"woven_cloth": 1})
        self.assertEqual(self.state()["result"]["world"]["chest"], {})

    def test_wear_counts_only_actual_dirt_removed(self):
        self.assertEqual(self.tool("broom"), {"quality": "standard", "percent": 100, "power": 1})
        cells = C.initial_cells("solar_dust")
        updates = [[i, 0] for i, v in enumerate(cells) if v][:200]
        self.h.act("Pete", "g_clean", sid="solar_dust", tool="broom", cells=updates)
        after = self.tool("broom")
        self.assertLess(after["percent"], 100)
        self.assertLess(after["power"], 1)
        self.h.act("Pete", "g_clean", sid="solar_dust", tool="broom", cells=updates)
        self.assertEqual(self.tool("broom"), after)
        self.assertEqual(self.tool("scrub")["percent"], 100)

    def test_worn_cloth_remains_useful_and_can_be_repaired(self):
        self.move(320, 362)
        self.h.act("Pete", "g_travel", exit="cottage_door")
        self.clean("sideboard_dust", "broom")
        self.clean("sb_grime", "cloth")
        self.assertEqual(self.tool("cloth"), {"quality": "standard", "percent": 0, "power": 0.6})
        self.move(280, 372)
        self.h.act("Pete", "g_travel", exit="cottage_out")
        self.bench()
        self.supply(fiber=1)
        self.h.act("Pete", "g_tool_service", tool="cloth", action="repair")
        self.assertEqual(self.tool("cloth")["percent"], 100)
        self.assertNotIn("fiber", self.state()["player"]["inv"])

    def test_research_and_upgrade_are_atomic_and_refuse_unowned_tools(self):
        self.bench()
        self.supply(planks=3, cord=2, woven_cloth=2, alloy=2)
        with self.assertRaisesRegex(ActionError, "Research"):
            self.h.act("Pete", "g_tool_service", tool="broom", action="reinforce")
        self.h.act("Pete", "g_tool_research")
        with self.assertRaisesRegex(ActionError, "already"):
            self.h.act("Pete", "g_tool_research")
        with self.assertRaisesRegex(ActionError, "tool"):
            self.h.act("Pete", "g_tool_service", tool="scraper", action="reinforce")

        def attempt():
            try:
                self.h.act("Pete", "g_tool_service", tool="broom", action="reinforce")
                return True
            except ActionError:
                return False

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: attempt(), range(2)))
        self.assertEqual(results.count(True), 1)
        self.assertEqual(self.tool("broom"), {"quality": "reinforced", "percent": 100, "power": 1.2})
        self.assertEqual(self.state()["player"]["inv"], {"planks": 1, "cord": 1, "woven_cloth": 1, "alloy": 1})

    def test_reinforcement_lasts_longer_and_persists_through_repair_and_restart(self):
        self.bench()
        self.supply(planks=2, cord=1, woven_cloth=1, alloy=1, fiber=1)
        self.h.act("Pete", "g_tool_research")
        self.h.act("Pete", "g_tool_service", tool="broom", action="reinforce")
        self.clean("solar_dust", "broom")
        self.assertAlmostEqual(self.tool("broom")["percent"], 73.5, delta=1)
        self.h.act("Pete", "g_tool_service", tool="broom", action="repair")
        self.h.act("Pete", "play_stop")
        self.h.st.db.close()
        self.h.st = open_store(os.path.join(self.h.dir.name, "t.sqlite3"), self.h.clock)
        self.h.act("Pete", "play_start")
        self.assertEqual(self.tool("broom"), {"quality": "reinforced", "percent": 100, "power": 1.2})
