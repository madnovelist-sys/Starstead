"""Farming through the same actions used by the browser."""

import os
import unittest

from helpers import ActionError, Household
from starstead import content as C
from starstead import world as W
from starstead.store import open_store


class FarmingTests(unittest.TestCase):
    CELL = 1630

    def setUp(self):
        self.h = Household()
        self.addCleanup(self.h.close)
        self.pete = self.h.setup()
        self.h.act("Pete", "play_start")

    def move(self, x=610, y=650, who="Pete"):
        self.h.act(who, "g_pos", x=x, y=y)

    def buy(self, seed):
        self.move(*C.OBJECTS["exchange"]["anchor"])
        self.h.act("Pete", "g_buy", item=seed)
        self.move()

    def clock(self, active_seconds):
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["clock"]["t"] = active_seconds
            W.save_world(self.h.st, w, bump=False)

    def inventory(self, who="Pete"):
        return self.h.act(who, "g_world")["player"]["inv"]

    def give(self, **items):
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            p["inv"].update(items)
            W.save_player(self.h.st, self.pete, p)

    def farm(self, action, seed=None, who="Pete", **target):
        return self.h.act(who, "g_farm", action=action, seed=seed,
                          **(target or {"target": "plot", "id": self.CELL}))["result"]

    def till(self):
        self.move()
        self.h.act("Pete", "g_till", cell=self.CELL)

    def plot(self):
        w = self.h.act("Pete", "g_world")["result"]["world"]
        return w["farming"]["plots"][str(self.CELL)]

    def greenhouse(self):
        sid = self.h.act("Pete", "g_plan", bp="greenhouse", x=610, y=650)["result"]["id"]
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["sites"][0]["status"] = "done"
            w["sites"][0]["stage"] = 3
            W.save_world(self.h.st, w)
        self.move(610, 585)
        return {"target": "bed", "id": sid, "idx": 0}

    def test_all_seed_types_can_be_bought_grown_and_sold(self):
        self.till()
        now = 0
        for crop, duration in [("sunroot", 150), ("glassbean", 180), ("emberpepper", 210), ("moongrain", 280)]:
            with self.subTest(crop=crop):
                seed = "seed_" + crop
                self.buy(seed)
                self.farm("plant", seed)
                self.farm("water")
                self.clock(now + 140)
                self.farm("water")
                now += duration
                self.clock(now)
                got = self.farm("harvest")["got"]
                self.assertGreaterEqual(got[crop], 1)
                self.assertEqual(self.inventory()[seed], 1)
                self.move(*C.OBJECTS["exchange"]["anchor"])
                self.assertGreater(self.h.act("Pete", "g_sell", item=crop)["result"]["got"], 0)

    def test_dry_soil_pauses_and_watering_resumes_growth(self):
        self.till()
        self.buy("seed_moongrain")
        self.farm("plant", "seed_moongrain")
        self.farm("water")
        self.clock(360)
        self.assertAlmostEqual(self.plot()["progress"], 160 / 280, places=3)
        self.assertEqual(self.plot()["moisture"], 0)
        with self.assertRaisesRegex(ActionError, "ripe"):
            self.farm("harvest")
        self.farm("water")
        self.clock(480)
        self.assertGreaterEqual(self.farm("harvest")["got"]["moongrain"], 1)

    def test_rain_overlapping_hand_watering_counts_only_once(self):
        self.till()
        self.buy("seed_sunroot")
        self.clock(1200)
        self.farm("plant", "seed_sunroot")
        self.farm("water")
        self.clock(1340)
        self.assertFalse(self.plot()["ready"])
        self.clock(1350)
        self.assertTrue(self.plot()["ready"])
        self.assertEqual(self.plot()["moisture"], 100)

    def test_rain_reaches_an_unwatered_outdoor_crop(self):
        self.till()
        self.buy("seed_sunroot")
        self.farm("plant", "seed_sunroot")
        self.clock(1430)
        self.assertTrue(self.plot()["ready"])

    def test_glassbeans_replenish_soil_and_compost_consumes_produce(self):
        self.till()
        self.buy("seed_glassbean")
        self.farm("plant", "seed_glassbean")
        self.farm("water")
        self.clock(130)
        self.farm("water")
        self.clock(180)
        self.assertEqual(self.farm("harvest")["got"]["glassbean"], 3)
        self.assertEqual(self.plot()["fertility"], 3)
        self.buy("seed_sunroot")
        self.farm("plant", "seed_sunroot")
        self.farm("water")
        self.clock(330)
        self.assertEqual(self.farm("harvest")["got"]["sunroot"], 4)
        self.assertEqual(self.plot()["fertility"], 2)
        self.farm("compost", "glassbean")
        self.assertEqual(self.inventory()["glassbean"], 1)
        self.assertEqual(self.plot()["fertility"], 3)

    def test_emberpepper_resists_pests_after_a_dry_spell(self):
        self.till()
        self.buy("seed_emberpepper")
        self.farm("plant", "seed_emberpepper")
        self.clock(60)
        self.assertFalse(self.plot()["pests"])
        self.farm("water")
        self.clock(190)
        self.farm("water")
        self.clock(270)
        self.assertEqual(self.farm("harvest")["got"]["emberpepper"], 3)

    def test_greenhouse_stays_dry_in_rain_and_grows_crops_faster(self):
        bed = self.greenhouse()
        self.give(seed_sunroot=1)
        self.farm("plant", "seed_sunroot", **bed)
        self.clock(1430)
        with self.assertRaisesRegex(ActionError, "ripe"):
            self.farm("harvest", **bed)
        self.farm("water", **bed)
        self.clock(1520)
        self.assertEqual(self.farm("harvest", **bed)["got"]["sunroot"], 4)

    def test_planter_legacy_crop_is_preserved_and_new_crop_blocks_pickup(self):
        self.give(planter=1, seed=1, seed_sunroot=1)
        self.move()
        pid = self.h.act("Pete", "g_place", item="planter", x=610, y=650)["result"]["id"]
        planter = {"target": "planter", "id": pid}
        self.h.act("Pete", "g_tend", pid=pid, action="plant")
        with self.assertRaisesRegex(ActionError, "already growing"):
            self.farm("plant", "seed_sunroot", **planter)
        self.clock(240)
        got = self.h.act("Pete", "g_tend", pid=pid, action="harvest")["result"]["got"]
        self.assertEqual(got["amberfruit"], 3)
        self.farm("plant", "seed_sunroot", **planter)
        for op, args in [("g_pickup", {"pid": pid}), ("g_tend", {"pid": pid, "action": "plant"})]:
            with self.assertRaises(ActionError):
                self.h.act("Pete", op, **args)
        self.farm("water", **planter)
        self.clock(390)
        self.assertGreater(self.farm("harvest", **planter)["got"]["sunroot"], 0)

    def test_building_and_landscape_preserve_tilled_ground(self):
        self.till()
        self.give(fence=1)
        with self.assertRaisesRegex(ActionError, "garden"):
            self.h.act("Pete", "g_place", item="fence", x=610, y=650)
        with self.assertRaisesRegex(ActionError, "garden"):
            self.h.act("Pete", "g_plan", bp="greenhouse", x=610, y=650)
        self.h.act("Pete", "g_ground", kind=1, cells=[self.CELL])
        self.assertIn("x", self.plot())

    def test_undo_pickup_restores_planter_soil(self):
        self.give(planter=1, amberfruit=2)
        self.move()
        pid = self.h.act("Pete", "g_place", item="planter", x=610, y=650)["result"]["id"]
        self.farm("compost", "amberfruit", target="planter", id=pid)
        self.h.act("Pete", "g_pickup", pid=pid)
        world = self.h.act("Pete", "g_world")["result"]["world"]
        self.h.act("Pete", "g_undo", entry=world["buildLog"][-1]["id"])
        world = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertEqual(world["farming"]["planters"][pid]["fertility"], 3)

    def test_distance_permissions_and_invalid_bed_indices(self):
        bed = self.greenhouse()
        with self.assertRaisesRegex(ActionError, "bed"):
            self.farm("water", **{**bed, "idx": -1})
        self.move(360, 690)
        with self.assertRaisesRegex(ActionError, "Walk"):
            self.h.act("Pete", "g_till", cell=self.CELL)
        ada = self.h.add("Ada")
        self.h.act("Pete", "member_update", id=ada, build=False)
        self.h.act("Ada", "play_start")
        self.move(who="Ada")
        with self.assertRaisesRegex(ActionError, "administrator"):
            self.h.act("Ada", "g_till", cell=self.CELL)

    def test_amberfruit_action_rejects_invalid_bed_indices_without_spending_seed(self):
        bed = self.greenhouse()
        self.give(seed=1)
        for idx in (-1, True, 0.5, 3):
            with self.subTest(idx=idx), self.assertRaisesRegex(ActionError, "bed"):
                self.h.act("Pete", "g_site_bed", sid=bed["id"], idx=idx, action="plant")
        self.assertEqual(self.inventory()["seed"], 1)

    def test_harvest_can_be_shared_but_cannot_be_claimed_twice(self):
        self.till()
        self.buy("seed_sunroot")
        self.farm("plant", "seed_sunroot")
        self.farm("water")
        self.h.add("Ada")
        self.h.act("Ada", "play_start")
        self.move(who="Ada")
        self.clock(150)
        self.assertEqual(self.farm("harvest", who="Ada")["got"]["seed_sunroot"], 1)
        with self.assertRaisesRegex(ActionError, "ripe"):
            self.farm("harvest")
        self.assertEqual(self.inventory("Ada")["seed_sunroot"], 1)
        self.assertNotIn("sunroot", self.inventory())

    def test_restart_and_offline_time_preserve_growth_and_moisture(self):
        self.till()
        self.buy("seed_sunroot")
        self.farm("plant", "seed_sunroot")
        self.farm("water")
        self.clock(120)
        before = self.plot()
        self.h.act("Pete", "play_stop")
        self.h.st.db.close()
        self.h.clock.advance(3600)
        self.h.st = open_store(os.path.join(self.h.dir.name, "t.sqlite3"), self.h.clock)
        self.h.act("Pete", "play_start")
        self.move()
        self.assertEqual(self.plot(), before)
        self.clock(150)
        self.assertTrue(self.plot()["ready"])

    def test_short_unclean_restart_does_not_grow_crops(self):
        self.till()
        self.buy("seed_sunroot")
        self.farm("plant", "seed_sunroot")
        self.farm("water")
        before = self.plot()
        # The previous browser did not send Save & exit before the server stopped.
        self.h.st.db.close()
        self.h.clock.advance(20)
        self.h.st = open_store(os.path.join(self.h.dir.name, "t.sqlite3"), self.h.clock)
        self.h.act("Pete", "play_start")
        self.assertEqual(self.plot(), before)
        self.h.clock.advance(10)
        self.h.act("Pete", "play_beat")
        self.assertAlmostEqual(self.plot()["progress"], 10 / 150, places=3)
