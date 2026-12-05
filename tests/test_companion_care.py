import unittest

from helpers import ActionError, Household
from starstead import world as W
from starstead.store import open_store


class CompanionCareTests(unittest.TestCase):
    cid = "sb_gold"

    def setUp(self):
        self.h = Household()
        self.addCleanup(self.h.close)
        self.pete = self.h.setup()
        self.h.act("Pete", "play_start")
        st = self.h.st
        with st.tx():
            w = W.world(st)
            w["creatures"][self.cid].update(owner=self.pete, name="Biscuit", cmd="follow",
                                          scene="homestead", x=600, y=650)
            p = W.player(st, self.pete)
            p["inv"].update(amberfruit=12, feeder=1)
            W.save_player(st, self.pete, p)
            W.save_world(st, w)
        st._world = None  # Open the pre-care fixture through the normal migration path.
        self.move(600, 650)

    def move(self, x, y, who="Pete"):
        return self.h.act(who, "g_pos", x=x, y=y, moving=True)["result"]

    def advance_play(self, seconds):
        for start in range(0, seconds, 10):
            self.h.clock.advance(min(10, seconds - start))
            self.h.act("Pete", "play_beat")

    def view(self):
        return self.h.act("Pete", "g_world")["result"]["world"]

    def needs(self):
        return self.view()["companionCare"][self.cid]

    def care(self, action, who="Pete"):
        return self.h.act(who, "g_companion_care", cid=self.cid, action=action)

    def shelter(self, status="done"):
        st = self.h.st
        with st.tx():
            w = W.world(st)
            w["sites"].append({"id": "shelter1", "bp": "shelter", "status": status, "scene": "homestead",
                               "x": 610, "y": 650, "owner": self.pete, "data": {}, "by": {}, "got": {}, "given": {}})
            W.save_world(st, w)

    def test_legacy_companion_starts_comfortably_and_offline_time_keeps_needs(self):
        self.assertEqual(self.view()["creatures"][self.cid]["name"], "Biscuit")
        initial = self.needs()
        self.assertGreater(initial["fullness"], 0.7)
        self.assertEqual(initial["rest"], 1)
        self.assertNotIn("sb_silver", self.view()["companionCare"])
        self.advance_play(100)
        before = self.needs()
        self.assertLess(before["fullness"], initial["fullness"])
        self.assertLess(before["rest"], initial["rest"])
        self.h.act("Pete", "play_stop")
        self.h.clock.advance(7200)
        self.h.st._world = None
        entered = self.h.act("Pete", "play_start")["enter"]
        self.assertEqual(entered["world"]["companionCare"][self.cid], before)
        self.assertEqual(entered["live"]["companionCare"][self.cid], before)

    def test_feeding_consumes_one_fruit_and_does_not_spend_while_full(self):
        fed = self.care("feed")
        self.assertEqual(fed["player"]["inv"]["amberfruit"], 11)
        self.assertEqual(fed["result"]["care"]["fullness"], 1)
        with self.assertRaisesRegex(ActionError, "full"):
            self.care("feed")
        self.assertEqual(self.h.act("Pete", "g_world")["player"]["inv"]["amberfruit"], 11)

    def test_direct_care_requires_the_owner_nearby(self):
        self.h.add("Ada")
        self.h.act("Ada", "play_start")
        self.move(605, 650, "Ada")
        with self.assertRaisesRegex(ActionError, "companion"):
            self.care("feed", "Ada")
        self.move(965, 465)
        with self.assertRaisesRegex(ActionError, "closer"):
            self.care("feed")

    def test_feeder_consumes_stock_once_for_a_hungry_companion_that_reaches_it(self):
        self.advance_play(240)
        pid = self.h.act("Pete", "g_place", item="feeder", x=690, y=670)["result"]["id"]
        self.h.act("Pete", "g_tend", pid=pid, action="stock", n=10)
        with self.assertRaisesRegex(ActionError, "full"):
            self.h.act("Pete", "g_tend", pid=pid, action="stock", n=2)
        self.move(600, 650)
        event = {"cid": self.cid, "type": "ate", "mode": "feeder", "pid": pid}
        self.assertEqual(self.h.act("Pete", "g_publish", events=[event])["result"]["results"], [])
        state = {"id": self.cid, "x": 720, "y": 676}
        results = self.h.act("Pete", "g_publish", states=[state], events=[event, event])["result"]["results"]
        self.assertEqual(len(results), 1)
        self.assertGreater(self.needs()["fullness"], 0.65)
        self.assertEqual(self.view()["placed"][0]["data"]["stock"], 9)

    def test_treat_still_feeds_a_companion(self):
        self.advance_play(200)
        before = self.needs()["fullness"]
        self.h.act("Pete", "g_praise", cid=self.cid, treat=True)
        self.assertGreater(self.needs()["fullness"], before)

    def test_napping_requires_a_finished_shelter_and_recovers_rest_over_time(self):
        self.advance_play(230)
        before = self.needs()["rest"]
        self.shelter(status="building")
        with self.assertRaisesRegex(ActionError, "finished shelter"):
            self.care("nap")
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["sites"][0]["status"] = "done"
            W.save_world(self.h.st, w)
        napping = self.care("nap")["result"]["care"]
        self.assertTrue(napping["napping"])
        self.assertEqual(napping["rest"], before)
        self.advance_play(10)
        self.assertGreater(self.needs()["rest"], before)
        self.advance_play(11)
        self.assertFalse(self.needs()["napping"])
        self.assertGreater(self.needs()["rest"], 0.98)

    def test_nap_finishes_between_play_heartbeats(self):
        self.shelter()
        self.advance_play(150)
        self.h.clock.advance(1)
        self.care("nap")
        self.advance_play(19)
        self.assertTrue(self.move(600, 650)["live"]["companionCare"][self.cid]["napping"])
        self.h.clock.advance(1)
        self.assertFalse(self.move(600, 650)["live"]["companionCare"][self.cid]["napping"])

    def test_nap_position_survives_restart_before_the_next_checkpoint(self):
        self.shelter()
        self.advance_play(150)
        with self.h.st.tx():
            w = W.world(self.h.st)
            w["creatures"][self.cid]["x"] = 820
            W.save_world(self.h.st, w)
        self.move(600, 650)
        self.h.act("Pete", "g_publish", states=[{"id": self.cid, "x": 640, "y": 650}])
        self.care("nap")
        self.h.act("Pete", "g_publish", states=[{"id": self.cid, "x": 822, "y": 650}])
        self.assertEqual(self.move(600, 650)["live"]["creatures"][self.cid]["x"], 640)
        path = self.h.st.path
        self.h.st.db.close()
        self.h.clock.advance(1800)
        self.h.st = open_store(path, self.h.clock)
        entered = self.h.act("Pete", "play_start")["enter"]["world"]
        self.assertTrue(entered["companionCare"][self.cid]["napping"])
        self.assertEqual(entered["creatures"][self.cid]["x"], 640)

    def test_a_command_wakes_a_companion_with_the_rest_it_earned(self):
        self.shelter()
        self.advance_play(450)
        self.care("nap")
        self.advance_play(5)
        resting = self.needs()
        self.h.act("Pete", "g_command", cid=self.cid, cmd="stay")
        woke = self.needs()
        self.assertFalse(woke["napping"])
        self.assertEqual(woke["rest"], resting["rest"])
        self.advance_play(20)
        self.assertLess(self.needs()["rest"], woke["rest"])

    def test_travelling_with_a_following_companion_ends_its_nap(self):
        self.shelter()
        self.advance_play(150)
        self.care("nap")
        self.move(965, 465)
        r = self.h.act("Pete", "g_travel", exit="to_fernwild")["result"]
        self.assertIn("Biscuit", r["followers"])
        self.assertFalse(self.needs()["napping"])

    def test_taking_down_the_shelter_ends_the_nap(self):
        self.shelter()
        self.advance_play(140)
        self.care("nap")
        self.advance_play(4)
        rest = self.needs()["rest"]
        self.h.act("Pete", "g_site_demolish", sid="shelter1")
        self.assertEqual(self.needs()["rest"], rest)
        self.assertFalse(self.needs()["napping"])
