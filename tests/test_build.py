"""Batch 2: building and decorating."""
import math
import unittest

from helpers import ActionError, Household
from starstead import build as B
from starstead import content as C
from starstead import world as W


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.pete = self.h.setup()
        self.ada = self.h.add("Ada")
        self.h.act("Pete", "play_start")
        self.h.act("Ada", "play_start")

    def tearDown(self):
        self.h.close()

    def give(self, mid, **items):
        with self.h.st.tx():
            p = W.player(self.h.st, mid)
            for k, v in items.items():
                p["inv"][k] = p["inv"].get(k, 0) + v
            W.save_player(self.h.st, mid, p)

    def inv(self, mid):
        with self.h.st.tx():
            return dict(W.player(self.h.st, mid)["inv"])

    def world(self, who="Pete"):
        return self.h.act(who, "g_world")["result"]["world"]

    def move(self, who, x, y):
        self.h.act(who, "g_pos", x=x, y=y)

    def go_inside(self, who):
        self.move(who, *C.EXITS[1]["anchor"])
        self.h.act(who, "g_travel", exit="cottage_door")

    # ------------------------------------------------------------ geometry
    def test_rotated_footprints_overlap_like_rectangles(self):
        a = B.rect(0, 0, 60, 8, 0)
        self.assertTrue(B.overlap(a, B.rect(50, 0, 60, 8, 0)))
        self.assertFalse(B.overlap(a, B.rect(62, 0, 60, 8, 0)))
        # a fence turned on end no longer reaches its neighbour
        self.assertFalse(B.overlap(B.rect(0, 0, 60, 8, math.pi / 2), B.rect(40, 0, 60, 8, math.pi / 2)))

    # ------------------------------------------------------------ placing, moving, painting
    def test_place_rotate_move_and_paint(self):
        self.give(self.pete, fence=2, paint=1, chair=1)
        a = self.h.act("Pete", "g_place", item="fence", x=600, y=640, rot=0)["result"]["id"]
        with self.assertRaises(ActionError):                                    # overlaps the first
            self.h.act("Pete", "g_place", item="fence", x=640, y=640, rot=0)
        b = self.h.act("Pete", "g_place", item="fence", x=660, y=640, rot=0)["result"]["id"]   # end to end
        self.h.act("Pete", "g_move", pid=b, x=634, y=674, rot=math.pi / 2)      # turn it to make a corner
        with self.assertRaises(ActionError):                                    # not on the pump
            self.h.act("Pete", "g_place", item="chair", x=700, y=420)
        self.h.act("Pete", "g_paint", pid=a, color="sage")
        w = self.world()
        fa = next(o for o in w["placed"] if o["id"] == a)
        fb = next(o for o in w["placed"] if o["id"] == b)
        self.assertEqual(fa["color"], "sage")
        self.assertAlmostEqual(fb["rot"], round(math.pi / 2, 3))
        self.assertNotIn("paint", self.inv(self.pete))
        with self.assertRaises(ActionError):                                    # out of paint
            self.h.act("Pete", "g_paint", pid=b, color="rose")
        self.h.act("Pete", "g_paint", pid=a, color=None)                       # stripping back is free

    def test_indoor_and_outdoor_things_stay_where_they_belong(self):
        self.give(self.pete, bed=1, planter=1, rug=1, chair=1)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_place", item="bed", x=600, y=640)
        self.go_inside("Pete")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_place", item="planter", x=150, y=150)
        with self.assertRaises(ActionError):                                    # into the stove
            self.h.act("Pete", "g_place", item="bed", x=470, y=80)
        with self.assertRaises(ActionError):                                    # blocking the door
            self.h.act("Pete", "g_place", item="bed", x=280, y=340)
        self.h.act("Pete", "g_place", item="bed", x=120, y=122, rot=0)
        rug = self.h.act("Pete", "g_place", item="rug", x=250, y=240)["result"]["id"]
        self.h.act("Pete", "g_place", item="chair", x=250, y=240)              # chairs stand on rugs
        self.assertEqual(len([o for o in self.world()["placed"] if o["scene"] == "interior"]), 3)
        self.assertTrue(rug)

    def test_sharing_controls_who_can_rearrange(self):
        self.give(self.pete, bench=1)
        pid = self.h.act("Pete", "g_place", item="bench", x=600, y=640)["result"]["id"]
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_move", pid=pid, x=600, y=700)
        self.h.act("Pete", "g_share", pid=pid, share="family")
        self.h.act("Ada", "g_move", pid=pid, x=600, y=700)
        with self.assertRaises(ActionError):                                    # only the maker decides sharing
            self.h.act("Ada", "g_share", pid=pid, share="owner")
        self.h.act("Pete", "member_update", id=self.ada, build=False)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_move", pid=pid, x=620, y=700)
        self.h.act("Pete", "g_pickup", pid=pid)
        self.assertEqual(self.inv(self.pete).get("bench"), 1)

    def test_admins_can_undo_changes(self):
        self.give(self.ada, lantern=1, paint=1)
        pid = self.h.act("Ada", "g_place", item="lantern", x=600, y=640)["result"]["id"]
        self.h.act("Ada", "g_move", pid=pid, x=640, y=660)
        log = self.world()["buildLog"]
        self.assertEqual([e["op"] for e in log], ["place", "move"])
        self.h.act("Pete", "g_undo", entry=log[-1]["id"])
        o = next(o for o in self.world()["placed"] if o["id"] == pid)
        self.assertEqual((o["x"], o["y"]), (600, 640))
        self.give(self.pete, lantern=1)
        mine = self.h.act("Pete", "g_place", item="lantern", x=300, y=700)["result"]["id"]
        mlog = self.world()["buildLog"][-1]
        with self.assertRaises(ActionError):                                    # Ada can't undo Pete
            self.h.act("Ada", "g_undo", entry=mlog["id"])
        self.h.act("Pete", "g_undo", entry=self.world()["buildLog"][0]["id"])   # Ada's placement
        self.assertNotIn(pid, [o["id"] for o in self.world()["placed"]])
        self.assertEqual(self.inv(self.ada).get("lantern"), 1)
        self.assertIn(mine, [o["id"] for o in self.world()["placed"]])

    # ------------------------------------------------------------ rooms
    def test_theme_comfort_and_resting(self):
        self.give(self.pete, paint=3, bed=1, rug=1, pottedplant=1, floorlamp=1)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_theme", theme="seaside")                    # outside
        self.go_inside("Pete")
        self.h.act("Pete", "g_theme", theme="seaside")
        bed = self.h.act("Pete", "g_place", item="bed", x=120, y=122)["result"]["id"]
        self.h.act("Pete", "g_place", item="rug", x=250, y=240)
        self.h.act("Pete", "g_place", item="pottedplant", x=380, y=320)
        self.h.act("Pete", "g_place", item="floorlamp", x=200, y=320)
        with self.h.st.tx():
            w = W.world(self.h.st)
            for s in w["surfaces"].values():
                s["done"] = True
            cf = B.comfort(w)
        self.assertEqual(cf["tier"], "Lovely" if cf["score"] >= 15 else "Homey" if cf["score"] >= 9 else "Cozy")
        self.assertIn("Rest", cf["caps"])
        self.move("Pete", 120, 230)
        r = self.h.act("Pete", "g_rest", pid=bed)["result"]
        self.assertGreater(r["bonus"], 0.05)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_rest", pid=bed)                             # once a day
        with self.h.st.tx():
            p = W.player(self.h.st, self.pete)
            before = p["xp"].get("building", 0)
            W.gain(p, "building", 10, "test")
            self.assertAlmostEqual(p["xp"]["building"] - before, 10 * (1 + r["bonus"]), places=2)

    # ------------------------------------------------------------ landscaping
    def test_landscaping_costs_and_undo(self):
        gw = 1000 // C.GROUND_CELL
        cells = [32 * gw + i for i in range(25, 31)]                           # a row near (500-620, 650)
        r = self.h.act("Pete", "g_ground", kind=1, cells=cells)["result"]
        self.assertEqual(r["changed"], 6)
        r = self.h.act("Pete", "g_ground", kind=2, cells=cells)["result"]      # paving needs stone
        self.assertEqual(r["changed"], 0)
        self.assertEqual(r["short"], "river stone")
        self.give(self.pete, stone=2)
        r = self.h.act("Pete", "g_ground", kind=2, cells=cells)["result"]
        self.assertEqual(r["changed"], 6)
        self.assertNotIn("stone", self.inv(self.pete))
        grid = C.decode_cells(self.world()["ground"]["homestead"]["cells"])
        self.assertEqual(grid[cells[0]], 2)
        self.h.act("Pete", "g_undo", entry=self.world()["buildLog"][-1]["id"])
        grid = C.decode_cells(self.world()["ground"]["homestead"]["cells"])
        self.assertEqual(grid[cells[0]], 1)
        self.assertEqual(self.h.act("Pete", "g_ground", kind=1, cells=[0, 1])["result"]["changed"], 0)   # off the grounds

    # ------------------------------------------------------------ outbuildings
    def test_outbuilding_needs_approval_materials_and_work(self):
        r = self.h.act("Ada", "g_plan", bp="shed", x=600, y=680)["result"]
        self.assertTrue(r["planned"])
        sid = r["id"]
        self.assertEqual(self.h.state("Pete")["plans"][0]["id"], sid)
        self.move("Ada", 600, 610)
        self.give(self.ada, stone=4)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_site_give", sid=sid, item="stone", n=4)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "plan_decide", sid=sid, yes=True)
        self.h.act("Pete", "plan_decide", sid=sid, yes=True)
        with self.assertRaises(ActionError):                                    # no materials yet
            self.h.act("Ada", "g_site_work", sid=sid)
        self.h.act("Ada", "g_site_give", sid=sid, item="stone", n=10)
        self.assertNotIn("stone", self.inv(self.ada))
        self.move("Pete", 600, 610)
        spec = C.BLUEPRINTS["shed"]
        for i, stage in enumerate(spec["stages"]):
            if i:
                self.give(self.pete, **stage["needs"])
                for k, n in stage["needs"].items():
                    self.h.act("Pete", "g_site_give", sid=sid, item=k, n=n)
            for _ in range(stage["work"]):
                self.h.clock.advance(3)
                self.h.act("Pete" if i % 2 else "Ada", "g_site_work", sid=sid)
        s = next(s for s in self.world()["sites"] if s["id"] == sid)
        self.assertEqual(s["status"], "done")
        self.assertIn("firstbuild", self.world()["found"])
        # the shed's shelves
        self.give(self.pete, wood=3)
        self.h.act("Pete", "g_site_store", sid=sid, mode="put", item="wood", n=3)
        self.h.act("Ada", "g_site_access", sid=sid, access="owner")             # Ada planned it, so it's hers
        with self.assertRaises(ActionError):                                    # private now, even to admins
            self.h.act("Pete", "g_site_store", sid=sid, mode="take", item="wood", n=1)
        self.move("Ada", 600, 610)
        self.h.act("Ada", "g_site_store", sid=sid, mode="take", item="wood", n=2)
        self.assertEqual(self.inv(self.ada).get("wood"), 2)

    def test_admin_plans_start_straight_away_and_cancelling_refunds(self):
        sid = self.h.act("Pete", "g_plan", bp="greenhouse", x=600, y=680)["result"]["id"]
        with self.assertRaises(ActionError):                                    # overlapping site
            self.h.act("Pete", "g_plan", bp="shed", x=640, y=690)
        self.give(self.ada, stone=3)
        self.move("Ada", 600, 610)
        self.h.act("Ada", "g_site_give", sid=sid, item="stone", n=3)
        self.give(self.pete, bench=1)
        with self.assertRaises(ActionError):                                    # can't put things on a site
            self.h.act("Pete", "g_place", item="bench", x=600, y=680)
        self.h.act("Pete", "g_site_cancel", sid=sid)
        self.assertEqual(self.inv(self.ada).get("stone"), 3)
        self.assertEqual(self.world()["sites"], [])

    def test_greenhouse_beds_grow_faster(self):
        sid = self.h.act("Pete", "g_plan", bp="greenhouse", x=600, y=680)["result"]["id"]
        with self.h.st.tx():
            w = W.world(self.h.st)
            s = w["sites"][0]
            s["status"], s["stage"] = "done", 3
            s["data"]["beds"] = [{"planted": None, "by": None} for _ in range(3)]
            W.save_world(self.h.st, w)
        self.give(self.pete, seed=1)
        self.move("Pete", 600, 610)
        self.h.act("Pete", "g_site_bed", sid=sid, idx=0, action="plant")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_site_bed", sid=sid, idx=0, action="harvest")
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["sites"][0]["data"]["beds"][0]["planted"] -= W.GROW_TIME * 0.6 + 1
            W.save_world(self.h.st, w)
        got = self.h.act("Pete", "g_site_bed", sid=sid, idx=0, action="harvest")["result"]["got"]
        self.assertEqual(got["amberfruit"], 4)

    # ------------------------------------------------------------ layouts
    def test_layouts_save_and_restore(self):
        self.give(self.pete, chair=2, endtable=1)
        a = self.h.act("Pete", "g_place", item="chair", x=560, y=640)["result"]["id"]
        self.h.act("Pete", "g_place", item="endtable", x=610, y=640)
        self.h.act("Pete", "g_layout_save", name="Tea corner")
        self.h.act("Pete", "g_move", pid=a, x=700, y=700, rot=1.0)
        self.h.act("Pete", "g_place", item="chair", x=660, y=640)
        r = self.h.act("Pete", "g_layout_apply", idx=0)["result"]
        self.assertEqual(r["blocked"], 0)
        spots = sorted((o["kind"], o["x"], o["y"]) for o in self.world()["placed"])
        self.assertIn(("chair", 560, 640), spots)                               # the nearest chair moved back
        self.assertIn(("endtable", 610, 640), spots)
        self.h.act("Pete", "g_undo", entry=self.world()["buildLog"][-1]["id"])
        self.assertNotIn(("chair", 560, 640), sorted((o["kind"], o["x"], o["y"]) for o in self.world()["placed"]))


if __name__ == "__main__":
    unittest.main()
