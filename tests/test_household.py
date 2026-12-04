import unittest

from helpers import ActionError, Household


class HouseholdTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.pete = self.h.setup()
        self.ada = self.h.add("Ada")
        self.kofi = self.h.add("Kofi")

    def tearDown(self):
        self.h.close()

    def test_five_accounts_share_one_household(self):
        for name in ("Ruth", "Sam"):
            self.h.add(name)
        s = self.h.state("Sam")
        self.assertEqual(len(s["members"]), 5)
        self.assertEqual(s["household"]["name"], "Test Homestead")
        with self.assertRaises(ActionError):
            self.h.act("Sam", "login", member_id=self.ada, pin="9999")

    def test_free_play_is_individual(self):
        self.h.task(title="Make bed", assign={"mode": "members", "ids": [self.ada, self.kofi]}, reward=5)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "blocked")
        self.assertEqual(self.h.state("Pete")["access"]["state"], "free")   # nothing required of Pete
        ada_occ = next(o for o in self.h.occs("Ada", "Make bed") if o["assignee"] == self.ada)
        self.h.act("Ada", "occ_complete", id=ada_occ["id"])
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")
        self.assertEqual(self.h.state("Kofi")["access"]["state"], "blocked")
        # Kofi can't complete Ada's task
        with self.assertRaises(ActionError):
            self.h.act("Kofi", "occ_complete", id=ada_occ["id"])

    def test_reward_credited_once_and_earned_play(self):
        self.h.task(title="Homework", assign={"mode": "members", "ids": [self.ada]}, reward=30)
        self.h.task(title="Laundry", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=15)
        laundry = self.h.occs("Ada", "Laundry")[0]
        self.h.act("Ada", "occ_complete", id=laundry["id"])
        with self.assertRaises(ActionError):
            self.h.act("Ada", "occ_complete", id=laundry["id"])
        a = self.h.state("Ada")["access"]
        self.assertEqual(a["state"], "earned")
        self.assertAlmostEqual(a["earned"], 15 * 60)
        # Earned play spends minutes; heartbeats charge real elapsed time once.
        self.h.act("Ada", "play_start")
        self.h.clock.advance(30)
        self.h.act("Ada", "play_beat")
        self.h.clock.advance(30)
        self.h.act("Ada", "play_beat")
        self.assertAlmostEqual(self.h.state("Ada")["access"]["earned"], 15 * 60 - 60)
        # A long gap (device asleep) charges at most the lease window
        self.h.clock.advance(600)
        self.h.act("Ada", "play_beat")
        self.assertGreaterEqual(self.h.state("Ada")["access"]["earned"], 15 * 60 - 60 - 40)

    def test_earned_minutes_run_out_and_stop_play(self):
        self.h.task(title="Homework", assign={"mode": "members", "ids": [self.ada]}, reward=30)
        self.h.task(title="Dishes", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=1)
        self.h.act("Ada", "occ_complete", id=self.h.occs("Ada", "Dishes")[0]["id"])
        self.h.act("Ada", "play_start")
        stopped = None
        for _ in range(5):
            self.h.clock.advance(20)
            stopped = self.h.act("Ada", "play_beat")["stopped"]
            if stopped:
                break
        self.assertTrue(stopped)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_gather", node="salvage")

    def test_minutes_expire_at_daily_reset(self):
        self.h.task(title="Dishes", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=20)
        self.h.task(title="Homework", assign={"mode": "members", "ids": [self.ada]}, reward=30)
        self.h.act("Ada", "occ_complete", id=self.h.occs("Ada", "Dishes")[0]["id"])
        self.assertGreater(self.h.state("Ada")["access"]["earned"], 0)
        self.h.clock.advance(24 * 3600)
        s = self.h.state("Ada")
        self.assertEqual(s["access"]["earned"], 0)
        self.assertEqual(s["access"]["state"], "blocked")   # new day, homework is due again

    def test_timer_is_server_side_and_survives_refresh(self):
        occ = self.h.task(title="Practice piano", assign={"mode": "members", "ids": [self.ada]},
                          reward=10, timer_min=2)
        occ = self.h.occs("Ada", "Practice piano")[0]
        self.h.act("Ada", "occ_timer", id=occ["id"], action="start")
        self.h.clock.advance(60)
        # "Refresh": a brand new state read still knows the timer is running
        o = self.h.occs("Ada", "Practice piano")[0]
        self.assertTrue(o["timer"]["running"])
        self.assertAlmostEqual(o["timer"]["elapsed"], 60, delta=1)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "occ_complete", id=occ["id"])
        self.h.act("Ada", "occ_timer", id=occ["id"], action="pause")
        self.h.clock.advance(300)
        self.assertAlmostEqual(self.h.occs("Ada", "Practice piano")[0]["timer"]["elapsed"], 60, delta=1)
        self.h.act("Ada", "occ_timer", id=occ["id"], action="resume")
        self.h.clock.advance(61)
        self.h.act("Ada", "occ_complete", id=occ["id"])
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")

    def test_one_timer_at_a_time(self):
        self.h.task(title="Read", assign={"mode": "members", "ids": [self.ada]}, timer_min=20)
        self.h.task(title="Tidy", assign={"mode": "members", "ids": [self.ada]}, timer_min=10)
        self.h.act("Ada", "occ_timer", id=self.h.occs("Ada", "Read")[0]["id"], action="start")
        with self.assertRaises(ActionError):
            self.h.act("Ada", "occ_timer", id=self.h.occs("Ada", "Tidy")[0]["id"], action="start")

    def test_approval_required_before_credit_and_access(self):
        self.h.task(title="Clean room", assign={"mode": "members", "ids": [self.ada]}, reward=10, verify=True)
        occ = self.h.occs("Ada", "Clean room")[0]
        self.h.act("Ada", "occ_complete", id=occ["id"])
        a = self.h.state("Ada")["access"]
        self.assertEqual(a["state"], "blocked")
        self.assertEqual(a["earned"], 0)
        with self.assertRaises(ActionError):      # Kofi isn't a verifier
            self.h.act("Kofi", "occ_review", id=occ["id"], decision="approve")
        self.h.act("Pete", "occ_review", id=occ["id"], decision="approve")
        a = self.h.state("Ada")["access"]
        self.assertEqual(a["state"], "free")
        self.assertAlmostEqual(a["earned"], 600)

    def test_dispute_revokes_only_unspent_and_reapproval_restores(self):
        self.h.task(title="Homework", assign={"mode": "members", "ids": [self.ada]}, reward=30)
        self.h.task(title="Laundry", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=10)
        occ = self.h.occs("Ada", "Laundry")[0]
        self.h.act("Ada", "occ_complete", id=occ["id"])
        self.h.act("Ada", "play_start")
        for _ in range(9):      # spend 4.5 minutes
            self.h.clock.advance(30)
            self.h.act("Ada", "play_beat")
        self.h.act("Ada", "play_stop")
        left = self.h.state("Ada")["access"]["earned"]
        self.assertAlmostEqual(left, 600 - 270, delta=1)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "occ_dispute", id=occ["id"], reason="mine")
        self.h.act("Kofi", "occ_dispute", id=occ["id"], reason="Clothes are still on the floor")
        self.assertEqual(self.h.state("Ada")["access"]["earned"], 0)
        self.h.act("Pete", "occ_review", id=occ["id"], decision="approve")
        self.assertAlmostEqual(self.h.state("Ada")["access"]["earned"], left, delta=1)
        # approving again never double-credits
        with self.assertRaises(ActionError):
            self.h.act("Pete", "occ_review", id=occ["id"], decision="approve")

    def test_scheduled_task_reactivates_gate(self):
        # Base clock is 15:00 local. An evening chore starts at 18:00.
        self.h.task(title="Feed the dog", assign={"mode": "members", "ids": [self.ada]}, active_from="18:00")
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")
        self.h.clock.advance(3 * 3600 + 60)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "blocked")

    def test_new_tasks_can_start_tomorrow(self):
        self.h.act("Pete", "task_save", title="Water plants", kind="required", reward=5,
                   assign={"mode": "members", "ids": [self.ada]}, starts_today=False)
        self.assertEqual(self.h.occs("Ada", "Water plants"), [])
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")
        self.h.clock.advance(24 * 3600)
        self.assertEqual(len(self.h.occs("Ada", "Water plants")), 1)

    def test_vacation_and_rest_preserve_progress(self):
        self.h.task(title="Homework", assign={"mode": "members", "ids": [self.ada]}, reward=30)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "blocked")
        self.h.act("Pete", "member_update", id=self.ada, rest_today=True)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")
        self.h.act("Pete", "member_update", id=self.ada, rest_today=False)
        self.h.act("Pete", "household_update", vacation=True)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")

    def test_manual_pause_quiet_hours_and_cap(self):
        self.h.act("Pete", "household_update", paused=True)
        self.assertEqual(self.h.state("Ada")["access"]["state"], "blocked")
        self.h.act("Pete", "household_update", paused=False)
        self.h.act("Pete", "member_update", id=self.ada, quiet_start="14:00", quiet_end="16:00")
        self.assertIn("Quiet", self.h.state("Ada")["access"]["reason"])
        self.h.act("Pete", "member_update", id=self.ada, quiet_start="", quiet_end="", daily_cap=1)
        self.h.act("Ada", "play_start")
        self.h.clock.advance(35)
        self.h.act("Ada", "play_beat")
        self.h.clock.advance(35)
        r = self.h.act("Ada", "play_beat")
        self.assertTrue(r["stopped"])

    def test_claimable_tasks_single_claim(self):
        occ = self.h.task(title="Take out trash", kind="optional", reward=5)
        self.h.act("Ada", "occ_claim", id=occ["id"])
        with self.assertRaises(ActionError):
            self.h.act("Kofi", "occ_claim", id=occ["id"])
        with self.assertRaises(ActionError):
            self.h.act("Kofi", "occ_complete", id=occ["id"])
        self.h.act("Ada", "occ_complete", id=occ["id"])
        self.assertAlmostEqual(self.h.state("Ada")["access"]["earned"], 300)

    def test_proposals_need_admin(self):
        self.h.act("Ada", "task_save", title="Bake bread", kind="optional", reward=20,
                   assign={"mode": "members", "ids": [self.ada]})
        s = self.h.state("Pete")
        prop = next(t for t in s["templates"] if t["title"] == "Bake bread")
        self.assertEqual(prop["status"], "proposed")
        self.assertEqual(self.h.occs("Ada", "Bake bread"), [])
        self.h.act("Pete", "proposal", id=prop["id"], accept=True, reward=10)
        self.assertEqual(self.h.occs("Ada", "Bake bread")[0]["reward"], 10)

    def test_subtasks_and_partial_credit(self):
        self.h.task(title="Kitchen", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=20,
                    subtasks=["Dishes", "Counters", "Floor", "Trash"], subtask_partial=True)
        occ = self.h.occs("Ada", "Kitchen")[0]
        with self.assertRaises(ActionError):
            self.h.act("Ada", "occ_complete", id=occ["id"])
        self.h.act("Ada", "occ_subtask", id=occ["id"], index=0, done=True)
        self.h.act("Ada", "occ_subtask", id=occ["id"], index=1, done=True)
        self.h.act("Ada", "occ_complete", id=occ["id"])
        self.assertAlmostEqual(self.h.state("Ada")["access"]["earned"], 600)

    def test_rotation_assigns_one_member_per_day(self):
        self.h.task(title="Walk dog", assign={"mode": "rotate", "ids": [self.ada, self.kofi]})
        first = self.h.occs("Pete", "Walk dog")
        self.assertEqual(len(first), 1)
        self.h.clock.advance(24 * 3600)
        second = self.h.occs("Pete", "Walk dog")
        self.assertNotEqual(first[0]["assignee"], second[0]["assignee"])

    def test_optional_chores_unlock_cosmetics(self):
        self.h.task(title="Extra", kind="optional", assign={"mode": "members", "ids": [self.ada]}, reward=1)
        self.h.act("Ada", "appearance", cosmetic="scarf")
        self.assertEqual(self.h.state("Ada")["me"]["player"]["appearance"]["cosmetic"], "")
        self.h.act("Ada", "occ_complete", id=self.h.occs("Ada", "Extra")[0]["id"])
        self.h.act("Ada", "appearance", cosmetic="scarf")
        self.assertEqual(self.h.state("Ada")["me"]["player"]["appearance"]["cosmetic"], "scarf")


if __name__ == "__main__":
    unittest.main()
