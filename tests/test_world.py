import math
import unittest

from helpers import ActionError, Household
from starstead import content as C
from starstead import world as W


class WorldTests(unittest.TestCase):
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
                if k == "tools":
                    p["tools"] += v
                else:
                    p["inv"][k] = p["inv"].get(k, 0) + v
            W.save_player(self.h.st, mid, p)

    def test_other_screens_get_velocity_route_and_stamp_to_glide_between_updates(self):
        self.h.act("Pete", "g_pos", x=300, y=400, facing=1, moving=True, vx=118, vy=-20,
                   path=[[340, 380], [400, 380], [99999, -50]])
        o = next(o for o in self.h.act("Ada", "g_pos", x=500, y=400)["result"]["live"]["others"] if o["id"] == self.pete)
        self.assertEqual((o["vx"], o["vy"]), (118, -20))
        size = C.SCENES[o["scene"]].get("size", [1000, 620])
        self.assertEqual(o["path"], [[340, 380], [400, 380], [float(size[0]), 0.0]])  # clamped to the scene
        self.assertIsInstance(o["at"], float)                                     # when it was measured
        # nonsense is dropped rather than relayed
        self.h.act("Pete", "g_pos", x=300, y=400, vx=1e9, vy="fast", path=[["a", 2]])
        o = next(o for o in self.h.act("Ada", "g_pos", x=500, y=400)["result"]["live"]["others"] if o["id"] == self.pete)
        self.assertEqual((o["vx"], o["vy"], o["path"]), (W.MAX_NET_SPEED, None, None))

    def move(self, who, x, y):
        return self.h.act(who, "g_pos", x=x, y=y, facing=1, moving=False)

    def wipe(self, who, sid, tool, upto=None):
        cells = C.initial_cells(sid)
        ups = [[i, 0] for i, v in enumerate(cells) if v][:upto]
        out = None
        for k in range(0, len(ups), 1000):
            out = self.h.act(who, "g_clean", sid=sid, tool=tool, cells=ups[k:k + 1000])["result"]
        return out

    def test_cleaning_is_shared_and_completes_once(self):
        # Pete and Ada both work the solar panels from the homestead
        cells = C.initial_cells("solar_dust")
        idx = [i for i, v in enumerate(cells) if v]
        half = len(idx) // 2
        self.h.act("Pete", "g_clean", sid="solar_dust", tool="broom", cells=[[i, 0] for i in idx[:half]])
        r = self.h.act("Ada", "g_clean", sid="solar_dust", tool="broom", cells=[[i, 0] for i in idx[half:]])
        self.assertEqual(r["result"]["completed"]["effect"], "power")
        w = self.h.act("Ada", "g_world")["result"]["world"]
        self.assertTrue(w["objects"]["solar"]["powered"])
        self.assertTrue(w["surfaces"]["solar_dust"]["done"])
        ev = [e for e in self.h.state("Pete")["events"] if e["kind"] == "restoration"]
        self.assertEqual(len(ev), 1)
        self.assertIn("Pete", ev[0]["text"])
        self.assertIn("Ada", ev[0]["text"])
        # dirt can never be added back by a client
        r = self.h.act("Ada", "g_clean", sid="solar_dust", tool="broom", cells=[[idx[0], 255]])
        self.assertTrue(r["result"].get("done"))

    def test_wrong_scene_and_missing_tool(self):
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_clean", sid="win_center", tool="cloth", cells=[[0, 0]])
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_clean", sid="pump_rust", tool="scraper", cells=[[0, 0]])

    def test_salvage_gives_scraper_then_pump_repair(self):
        self.move("Pete", 748, 645)
        r = self.h.act("Pete", "g_gather", node="salvage")["result"]
        self.assertEqual(r["find"], "scraper")
        self.assertIn("scraper", self.h.act("Pete", "g_pos", x=830, y=506)["player"]["tools"])
        with self.assertRaises(ActionError):        # regrowing
            self.h.act("Pete", "g_gather", node="salvage")
        self.move("Pete", 700, 476)
        with self.assertRaises(ActionError):        # rust first
            self.h.act("Pete", "g_repair", object="pump")
        self.wipe("Pete", "pump_rust", "scraper")
        with self.assertRaises(ActionError):        # materials
            self.h.act("Pete", "g_repair", object="pump")
        self.give(self.pete, alloy=2, fiber=1)
        self.h.act("Pete", "g_repair", object="pump")
        self.assertTrue(self.h.act("Pete", "g_world")["result"]["world"]["objects"]["pump"]["repaired"])
        self.assertEqual(self.h.act("Pete", "g_pos", x=700, y=476)["player"]["inv"].get("alloy"), 1)

    def test_gathering_needs_proximity_and_active_time_regrowth(self):
        self.move("Ada", 965, 465)
        self.h.act("Ada", "g_travel", exit="to_fernwild")
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_gather", node="amber1")
        self.move("Ada", 330, 380)
        got = self.h.act("Ada", "g_gather", node="amber1")["result"]["got"]
        self.assertEqual(got["amberfruit"], 2)
        # real time passing with nobody playing does not regrow the bush
        self.h.act("Ada", "play_stop")
        self.h.act("Pete", "play_stop")
        self.h.clock.advance(3600)
        self.h.act("Ada", "play_start")
        self.move("Ada", 330, 380)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_gather", node="amber1")
        for _ in range(5):
            self.h.clock.advance(30)
            self.h.act("Ada", "play_beat")
        self.move("Ada", 330, 380)
        self.h.act("Ada", "g_gather", node="amber1")

    def test_concurrent_gather_cannot_duplicate(self):
        self.move("Pete", 748, 645)
        self.move("Ada", 748, 645)
        self.h.act("Pete", "g_gather", node="salvage")
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_gather", node="salvage")

    def test_crafting_and_placement(self):
        self.give(self.pete, wood=10, stone=4, alloy=1, fiber=3, seed=1)
        self.move("Pete", 230, 582)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_craft", recipe="planter")   # bench not restored
        self.wipe("Pete", "bench_grime", "scrub")
        self.h.act("Pete", "g_repair", object="workbench")
        self.h.act("Pete", "g_craft", recipe="planter")
        self.h.act("Pete", "g_craft", recipe="lantern")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_place", item="planter", x=700, y=420)   # pump is there
        pid = self.h.act("Pete", "g_place", item="planter", x=520, y=600)["result"]["id"]
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_place", item="lantern", x=525, y=602)   # too close
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_pickup", pid=pid)                       # not hers
        self.move("Pete", 520, 630)
        self.h.act("Pete", "g_tend", pid=pid, action="plant")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_tend", pid=pid, action="harvest")
        for _ in range(9):
            self.h.clock.advance(30)
            self.h.act("Pete", "play_beat")
            self.h.act("Ada", "play_beat")
        self.move("Pete", 520, 630)
        got = self.h.act("Pete", "g_tend", pid=pid, action="harvest")["result"]["got"]
        self.assertEqual(got["amberfruit"], 3)

    def test_floorboard_revealed_by_sweeping(self):
        self.move("Pete", 320, 362)
        self.h.act("Pete", "g_travel", exit="cottage_door")
        self.wipe("Pete", "floor_dust", "broom")
        w = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertTrue(w["objects"]["floorboard"]["revealed"])
        self.move("Pete", 118, 232)
        self.h.act("Pete", "g_floorboard")
        found = self.h.act("Pete", "g_world")["result"]["world"]["found"]
        self.assertIn("okafor1", found)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_floorboard")

    def test_sideboard_restoration_stages(self):
        self.give(self.pete, tools=["scraper"])
        self.move("Pete", 320, 362)
        self.h.act("Pete", "g_travel", exit="cottage_door")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_clean", sid="sb_grime", tool="cloth", cells=[[100, 0]])
        r = self.wipe("Pete", "sideboard_dust", "broom")
        self.assertEqual(r["completed"]["effect"], "workshop")
        # varnish is protected while grime still covers it
        self.assertEqual(self.h.act("Pete", "g_clean", sid="sb_varnish", tool="scraper",
                                    cells=[[100, 0]])["result"]["removed"], 0)
        self.wipe("Pete", "sb_grime", "cloth")
        self.wipe("Pete", "sb_varnish", "scraper")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_clean", sid="sb_raw", tool="finish", cells=[[100, 0]])
        self.h.act("Pete", "g_finish", finish="sage")
        r = self.wipe("Pete", "sb_raw", "finish")
        self.assertEqual(r["completed"]["effect"], "restored")
        found = self.h.act("Pete", "g_world")["result"]["world"]["found"]
        self.assertIn("carving", found)
        self.assertIn("okafor3", found)

    def test_creature_trust_through_patience_and_hand_feeding(self):
        st = self.h.st
        self.h.act("Ada", "play_stop")
        self.move("Pete", 965, 465)
        self.h.act("Pete", "g_travel", exit="to_fernwild")
        # stand still near the gold sailback; familiarity and some trust grow
        for _ in range(40):
            self.h.clock.advance(5)
            self.move("Pete", 500, 470)
            self.h.act("Pete", "play_beat") if _ % 6 == 0 else None
        p = W.player(st, self.pete)
        rel = p["rel"]["sb_gold"]
        self.assertGreater(rel["fam"], 100)
        self.assertLessEqual(rel["trust"], C.OBSERVE_TRUST_CAP)
        self.assertIn("sailback", self.h.act("Pete", "g_world")["result"]["world"]["found"])
        # hand feeding: the host reports the creature ate; server checks a real offer existed
        bogus = self.h.act("Pete", "g_publish", states=[], events=[{"cid": "sb_gold", "type": "ate", "by": self.pete}])
        self.assertEqual(bogus["result"]["results"], [])
        self.give(self.pete, amberfruit=6)
        rel = W.player(st, self.pete)["rel"]["sb_gold"]
        for i in range(6):
            self.h.act("Pete", "g_offer", cid="sb_gold", mode="hand")
            r = self.h.act("Pete", "g_publish", states=[{"id": "sb_gold", "x": 520, "y": 470}],
                           events=[{"cid": "sb_gold", "type": "ate", "by": self.pete}])
            self.assertEqual(len(r["result"]["results"]), 1)
            if r["result"]["results"][0]["canBond"]:
                break
        self.assertGreaterEqual(rel["trust"], C.TRUST_BOND)
        self.h.act("Pete", "g_bond", cid="sb_gold", name="Biscuit")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_bond", cid="sb_gold", name="Again")
        w = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertEqual(w["creatures"]["sb_gold"]["owner"], self.pete)
        self.assertEqual(w["creatures"]["sb_gold"]["cmd"], "follow")
        # Biscuit follows Pete home
        self.move("Pete", 14, 560)
        r = self.h.act("Pete", "g_travel", exit="to_homestead")["result"]
        self.assertIn("Biscuit", r["followers"])
        # training: command, host reports compliance, praise strengthens the habit
        self.h.act("Pete", "g_command", cid="sb_gold", cmd="stay")
        self.h.act("Pete", "g_publish", states=[], events=[{"cid": "sb_gold", "type": "complied", "by": self.pete,
                                                             "cmd": "stay"}])
        r = self.h.act("Pete", "g_praise", cid="sb_gold", treat=False)["result"]
        self.assertEqual(r["learned"], "stay")
        self.assertGreater(r["strength"], 0)
        texts = " ".join(e["text"] for e in self.h.state("Pete")["events"])
        self.assertIn("named it Biscuit", texts)
        self.assertIn("ate amberfruit from Pete's hand", texts)

    def test_startling_lowers_trust(self):
        self.h.act("Ada", "play_stop")
        self.move("Pete", 965, 465)
        self.h.act("Pete", "g_travel", exit="to_fernwild")
        self.move("Pete", 500, 470)
        rel = W._rel(W.player(self.h.st, self.pete), "sb_silver")
        rel["trust"] = 20
        self.h.act("Pete", "g_pos", x=500, y=470, moving=True, slow=False, vx=118, vy=0)
        self.h.act("Pete", "g_publish", states=[], events=[{"cid": "sb_silver", "type": "startled", "by": self.pete}])
        self.assertEqual(rel["trust"], 17)
        self.assertGreater(rel["chase"], 0)

    def test_quiet_walkers_and_other_players_pets_do_not_record_startles(self):
        self.h.act("Ada", "play_stop")
        self.move("Pete", 965, 465)
        self.h.act("Pete", "g_travel", exit="to_fernwild")
        st = self.h.st
        cid = "sb_silver"
        rel = W._rel(W.player(st, self.pete), cid)
        rel["trust"] = 20
        event = {"cid": cid, "type": "startled", "by": self.pete}
        self.h.act("Pete", "g_pos", x=500, y=470, moving=True, slow=True, vx=50, vy=0)
        self.h.act("Pete", "g_publish", states=[], events=[event])
        self.assertEqual((rel["trust"], rel["startle"]), (20, 0))
        with st.tx():
            w = W.world(st)
            w["creatures"][cid]["owner"] = self.ada
            W.save_world(st, w)
        self.h.act("Pete", "g_pos", x=500, y=470, moving=True, slow=False, vx=118, vy=0)
        self.h.act("Pete", "g_publish", states=[], events=[event])
        self.assertEqual((rel["trust"], rel["startle"]), (20, 0))

    def test_only_scene_host_can_publish(self):
        self.move("Pete", 560, 520)
        self.move("Ada", 580, 520)
        hosts = self.h.act("Ada", "g_pos", x=580, y=520)["result"]["live"]["hosts"]
        self.assertEqual(hosts["homestead"], self.pete)
        r = self.h.act("Ada", "g_publish", states=[], events=[])
        self.assertFalse(r["result"]["host"])

    def test_facing_and_reach_height_reach_other_players(self):
        self.move("Ada", 580, 520)
        self.h.act("Pete", "g_pos", x=600, y=330, act="scrub", tool="broom", tx=590, ty=240, th=52.4, yaw=-2.1)
        live = self.h.act("Ada", "g_pos", x=580, y=520)["result"]["live"]
        pete = next(o for o in live["others"] if o["id"] == self.pete)
        self.assertEqual((pete["tx"], pete["ty"], pete["th"], pete["yaw"]), (590, 240, 52.4, -2.1))
        self.h.act("Pete", "g_pos", x=600, y=330, yaw="nonsense", th=float("nan"))
        live = self.h.act("Ada", "g_pos", x=580, y=520)["result"]["live"]
        pete = next(o for o in live["others"] if o["id"] == self.pete)
        self.assertIsNone(pete["yaw"]); self.assertIsNone(pete["th"])

    def test_play_session_required_for_world_actions(self):
        self.h.act("Ada", "play_stop")
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_gather", node="salvage")

    def test_lower_layer_opens_once_top_layer_is_done(self):
        self.give(self.pete, tools=["scraper"])
        self.move("Pete", 320, 362)
        self.h.act("Pete", "g_travel", exit="cottage_door")
        self.wipe("Pete", "sideboard_dust", "broom")
        # clean only most of the grime: it completes, but a little stays behind
        cells = C.initial_cells("sb_grime")
        idx = [i for i, v in enumerate(cells) if v]
        keep = set(idx[-len(idx) // 20:])
        self.h.act("Pete", "g_clean", sid="sb_grime", tool="cloth", cells=[[i, 0] for i in idx if i not in keep][:1200])
        rest = [[i, 0] for i in idx if i not in keep][1200:]
        if rest:
            self.h.act("Pete", "g_clean", sid="sb_grime", tool="cloth", cells=rest)
        self.assertTrue(self.h.act("Pete", "g_world")["result"]["world"]["surfaces"]["sb_grime"]["done"])
        # varnish under the leftover grime can still be stripped
        target = sorted(keep)[0]
        r = self.h.act("Pete", "g_clean", sid="sb_varnish", tool="scraper", cells=[[target, 0]])
        self.assertGreater(r["result"]["removed"], 0)

    def test_glowmoths_only_at_night_in_the_fernwild(self):
        self.move("Pete", 965, 465)
        self.h.act("Pete", "g_travel", exit="to_fernwild")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_glowmoth")
        with self.h.st.tx():
            W.world(self.h.st)["clock"]["t"] = 700        # 10 PM on the planet
        self.h.act("Pete", "g_glowmoth")
        self.assertIn("glowmoth", self.h.act("Pete", "g_world")["result"]["world"]["found"])

    def test_old_layout_saves_migrate(self):
        import json
        st = self.h.st
        with st.tx():
            w = W.world(st)
            w["layout"] = 1
            w["surfaces"]["solar_dust"]["cells"] = C.encode_cells(bytes(407))     # old 37x11 grid, finished
            w["surfaces"]["solar_dust"]["done"] = True
            w["surfaces"]["pump_rust"]["cells"] = C.encode_cells(bytes([200]) * 240)
            w["surfaces"]["pump_rust"]["done"] = False
            w["placed"].append({"id": "old", "kind": "bench", "scene": "homestead", "x": 300, "y": 200, "owner": self.pete, "data": {}})
            W.save_world(st, w)
            st._world = None
            st.__dict__["_players"] = {}
        w = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertTrue(w["surfaces"]["solar_dust"]["done"])
        self.assertFalse(w["surfaces"]["pump_rust"]["done"])
        self.assertFalse(any(o["id"] == "old" for o in w["placed"]))
        self.assertEqual(self.h.act("Pete", "g_pos", x=560, y=520)["player"]["inv"].get("bench"), 1)

    def test_old_layout_restarts_unfinished_3d_surfaces(self):
        st = self.h.st
        fresh = C.initial_cells("cottage_moss")
        self.assertGreater(sum(fresh), 0)
        with st.tx():
            w = W.world(st)
            w["layout"] = 1
            w["surfaces"]["cottage_moss"]["cells"] = C.encode_cells(bytes(len(fresh)))   # same grid, old pattern
            w["surfaces"]["cottage_moss"]["done"] = False
            W.save_world(st, w)
            st._world = None
        w = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertEqual(C.decode_cells(w["surfaces"]["cottage_moss"]["cells"]), fresh)

    def test_layout3_moves_things_out_of_the_new_cottage_and_fernwild_walls(self):
        st = self.h.st
        with st.tx():
            w = W.world(st)
            w["layout"] = 2
            w["placed"].append({"id": "p99", "kind": "lantern", "scene": "interior", "x": 700, "y": 560,
                                "owner": self.pete, "data": {}})
            w["placed"].append({"id": "p98", "kind": "bench", "scene": "interior", "x": 300, "y": 300,
                                "owner": self.pete, "data": {}})
            w["creatures"]["sb_gold"].update({"scene": "interior", "x": 800, "y": 500})
            w["surfaces"]["win_center"]["done"] = True
            W.save_world(st, w)
            st._world = None
        w = self.h.act("Pete", "g_world")["result"]["world"]
        ids = [o["id"] for o in w["placed"]]
        self.assertNotIn("p99", ids)
        self.assertIn("p98", ids)
        self.assertEqual((w["creatures"]["sb_gold"]["x"], w["creatures"]["sb_gold"]["y"]), tuple(C.SCENES["interior"]["spawn"]))
        self.assertTrue(w["surfaces"]["win_center"]["done"])
        self.assertFalse(w["surfaces"]["floor_dust"]["done"])
        p = self.h.act("Pete", "g_pos", x=560, y=520)["player"]
        self.assertEqual(p["inv"].get("lantern"), 1)

    def test_every_node_exit_and_object_is_reachable(self):
        for nid, n in C.NODES.items():
            sc = C.SCENES[n["scene"]]
            self.assertTrue(any(W._in_walk(n["scene"], n["pos"][0] + dx, n["pos"][1] + dy)
                                for dx in range(-110, 111, 10) for dy in range(-110, 111, 10)
                                if math.hypot(dx, dy) < 110), nid)
        for e in C.EXITS:
            self.assertTrue(W._in_walk(e["scene"], *e["anchor"]), e["id"])
            self.assertTrue(W._in_walk(e["to"], *e["arrive"]), e["id"])
        for oid, o in C.OBJECTS.items():
            self.assertTrue(W._in_walk(o["scene"], *o["anchor"]), oid)
        for sid, sc in C.SCENES.items():
            self.assertTrue(W._in_walk(sid, *sc["spawn"]), sid)
        for cid, c in C.WILD_CREATURES.items():
            self.assertTrue(W._in_walk(C.SPECIES[c["species"]]["home"], *c["pos"]), cid)

    def test_wall_moss_climbs_from_the_ground(self):
        x0, y0, wd, ht, cs = C.surface_grid("cottage_moss")
        cells = C.initial_cells("cottage_moss")
        top = sum(cells[:wd * 3]) / (wd * 3)
        foot = sum(cells[-wd * 3:]) / (wd * 3)
        self.assertGreater(foot, top * 2)
        self.assertGreater(foot, 150)

    def test_world_survives_restart(self):
        self.wipe("Pete", "solar_dust", "broom")
        self.h.st._world = None
        self.h.st.__dict__["_players"] = {}
        w = self.h.act("Pete", "g_world")["result"]["world"]
        self.assertTrue(w["objects"]["solar"]["powered"])


if __name__ == "__main__":
    unittest.main()
