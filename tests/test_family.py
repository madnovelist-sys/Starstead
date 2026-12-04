"""Batch 1: personal tasks, family sessions, the noticeboard, goals and the in-game economy."""
import unittest

from helpers import ActionError, Household
from starstead import content as C
from starstead import world as W


class FamilyTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.pete = self.h.setup()
        self.ada = self.h.add("Ada")

    def tearDown(self):
        self.h.close()

    def ledger(self, mid, kind):
        return self.h.st.one("SELECT COALESCE(SUM(minutes),0) AS m FROM ledger WHERE member_id=? AND kind=?",
                             (mid, kind))["m"]

    def test_personal_tasks_are_private_unrewarded_and_never_gate_play(self):
        self.h.act("Ada", "task_save", title="Practice piano", kind="personal", reward=30, private=True)
        mine = self.h.occs("Ada", "Practice piano")
        self.assertEqual(len(mine), 1)
        self.assertTrue(mine[0]["private"])
        self.assertEqual(mine[0]["reward"], 0)
        self.assertEqual(self.h.occs("Pete", "Practice piano"), [])          # not even the admin sees it
        self.assertFalse(any(t["title"] == "Practice piano" for t in self.h.state("Pete")["templates"]))
        self.assertEqual(self.h.state("Ada")["access"]["state"], "free")      # doesn't gate Free Play
        self.h.act("Ada", "occ_complete", id=mine[0]["id"])
        self.assertEqual(self.ledger(self.ada, "earn"), 0)
        self.assertFalse(any("piano" in e["text"] for e in self.h.state("Pete")["events"]))
        with self.assertRaises(ActionError):                                  # admins can't remove it either
            self.h.act("Pete", "task_archive", id=mine[0]["tid"])
        self.h.act("Ada", "task_archive", id=mine[0]["tid"])

    def test_family_session_shares_a_bonus_once_when_everything_is_done(self):
        self.h.act("Pete", "household_update", session_bonus=4)
        self.h.act("Pete", "session_start", title="Kitchen blitz", minutes=20, items=["Dishes", "Counters", "Floor"])
        with self.assertRaises(ActionError):
            self.h.act("Ada", "session_start", title="Another", minutes=10, items=["x"])
        self.h.act("Ada", "session_join")
        self.h.act("Ada", "session_tick", index=0)
        self.h.act("Pete", "session_tick", index=1)
        self.assertEqual(self.ledger(self.ada, "session"), 0)
        self.h.act("Ada", "session_tick", index=2)
        self.assertIsNone(self.h.state("Pete")["session"])
        self.assertEqual(self.ledger(self.ada, "session"), 4)
        self.assertEqual(self.ledger(self.pete, "session"), 4)
        self.assertTrue(any("Kitchen blitz" in e["text"] and "3 of 3" in e["text"] for e in self.h.state("Pete")["events"]))

    def test_unfinished_or_cancelled_sessions_earn_no_bonus(self):
        self.h.act("Ada", "session_start", title="Garage", minutes=5, items=["Sweep", "Shelves"])
        self.h.act("Ada", "session_tick", index=0)
        self.h.clock.advance(6 * 60)
        self.assertIsNone(self.h.state("Ada")["session"])                     # time ran out
        self.assertEqual(self.ledger(self.ada, "session"), 0)
        self.h.act("Pete", "session_start", title="Yard", minutes=10, items=["Leaves"])
        self.h.act("Ada", "session_tick", index=0, done=False)
        self.h.act("Pete", "member_update", id=self.ada, role="member")
        self.h.act("Pete", "session_end")                                      # the starter can call it off
        self.assertIsNone(self.h.state("Ada")["session"])
        self.assertEqual(self.ledger(self.ada, "session"), 0)

    def test_noticeboard_proposals_vote_and_close(self):
        self.h.act("Ada", "post", kind="proposal", text="Build a greenhouse by the pump")
        pid = self.h.state("Ada")["posts"][0]["id"]
        self.h.act("Pete", "post_vote", id=pid, choice="yes")
        self.h.act("Ada", "post_vote", id=pid, choice="yes")
        self.h.act("Pete", "post_reply", id=pid, text="Love it")
        post = self.h.state("Pete")["posts"][0]
        self.assertEqual(len(post["votes"]), 2)
        self.assertEqual(post["replies"][0]["text"], "Love it")
        self.h.act("Ada", "post_close", id=pid)
        self.assertEqual(self.h.state("Pete")["posts"][0]["outcome"], "adopted")
        with self.assertRaises(ActionError):
            self.h.act("Pete", "post_vote", id=pid, choice="no")
        self.h.act("Pete", "post", kind="note", text="Dinner at six")
        nid = self.h.state("Pete")["posts"][0]["id"]
        with self.assertRaises(ActionError):
            self.h.act("Ada", "post_delete", id=nid)

    def test_goals_progress_and_privacy(self):
        self.h.act("Ada", "goal_add", title="Read 3 books", target=3, private=False)
        self.h.act("Ada", "goal_add", title="Secret plan", target=1, private=True)
        goals = self.h.state("Pete")["goals"]
        self.assertEqual([g["title"] for g in goals], ["Read 3 books"])
        gid = goals[0]["id"]
        for _ in range(4):
            self.h.act("Ada", "goal_step", id=gid, delta=1)
        g = next(g for g in self.h.state("Ada")["goals"] if g["id"] == gid)
        self.assertEqual((g["progress"], g["done"]), (3, True))
        self.assertTrue(any("Read 3 books" in e["text"] for e in self.h.state("Pete")["events"]))


class EconomyTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.pete = self.h.setup()
        self.ada = self.h.add("Ada")
        self.h.act("Pete", "play_start")
        self.h.act("Ada", "play_start")

    def tearDown(self):
        self.h.close()

    def give(self, mid, coins=None, **items):
        with self.h.st.tx():
            p = W.player(self.h.st, mid)
            for k, v in items.items():
                p["inv"][k] = p["inv"].get(k, 0) + v
            if coins is not None:
                p["coins"] = coins
            W.save_player(self.h.st, mid, p)

    def inv(self, mid):
        with self.h.st.tx():
            p = W.player(self.h.st, mid)
            return dict(p["inv"]), p["coins"]

    def move(self, who, x, y):
        self.h.act(who, "g_pos", x=x, y=y)

    def test_exchange_buys_and_sells_only_up_close(self):
        self.give(self.pete, wood=5)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_sell", item="wood", n=2)
        self.move("Pete", *C.OBJECTS["exchange"]["anchor"])
        self.h.act("Pete", "g_sell", item="wood", n=2)
        inv, coins = self.inv(self.pete)
        self.assertEqual((inv["wood"], coins), (3, C.START_COINS + 2 * C.EXCHANGE_SELL["wood"]))
        self.h.act("Pete", "g_buy", item="seed", n=1)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_buy", item="seed", n=20)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_buy", item="lantern", n=1)

    def test_gifts_and_trades_are_checked_and_atomic(self):
        self.give(self.pete, amberfruit=3)
        self.give(self.ada, fiber=2)
        self.h.act("Pete", "g_gift", to=self.ada, items={"amberfruit": 1}, coins=5)
        self.assertEqual(self.inv(self.ada)[0]["amberfruit"], 1)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_gift", to=self.ada, items={"amberfruit": 9})
        r = self.h.act("Pete", "g_trade", to=self.ada, give={"amberfruit": 2}, want={"fiber": 2})
        tid = r["result"]["id"]
        # Pete spends the fruit elsewhere before Ada answers: the trade can no longer go through
        self.give(self.pete, amberfruit=-2)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_trade_answer", id=tid, accept=True)
        self.assertEqual(self.inv(self.ada)[0]["fiber"], 2)
        self.give(self.pete, amberfruit=2)
        tid = self.h.act("Pete", "g_trade", to=self.ada, give={"amberfruit": 2}, want={"fiber": 1}, wantCoins=1)["result"]["id"]
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_trade_answer", id=tid, accept=True)        # not addressed to Pete
        self.h.act("Ada", "g_trade_answer", id=tid, accept=True)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_trade_answer", id=tid, accept=True)         # settles only once
        a, b = self.inv(self.ada), self.inv(self.pete)
        self.assertEqual((a[0]["amberfruit"], a[0]["fiber"]), (3, 1))
        self.assertEqual(b[0].get("fiber"), 1)

    def test_family_chest_permissions_and_crafting_from_it(self):
        self.h.act("Pete", "g_pos", x=320, y=362)
        self.h.act("Pete", "g_travel", exit="cottage_door")
        self.move("Pete", *C.OBJECTS["chest"]["anchor"])
        self.give(self.pete, wood=4)
        self.h.act("Pete", "g_chest", mode="put", item="wood", n=4)
        self.assertEqual(self.h.act("Pete", "g_world")["result"]["world"]["chest"]["wood"], 4)
        self.h.act("Pete", "member_update", id=self.ada, chest_take=False)
        self.h.act("Ada", "g_pos", x=320, y=362)
        self.h.act("Ada", "g_travel", exit="cottage_door")
        self.move("Ada", *C.OBJECTS["chest"]["anchor"])
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_chest", mode="take", item="wood", n=1)
        # the workbench draws on the chest for anyone allowed to use it
        with self.h.st.tx():
            w = W.world(self.h.st); w["objects"]["workbench"]["restored"] = True; W.save_world(self.h.st, w)
        self.h.act("Pete", "g_pos", x=320, y=392)
        self.h.st.presence[self.pete]["scene"] = "interior"
        self.h.act("Pete", "g_travel", exit="cottage_out")
        self.move("Pete", *C.OBJECTS["workbench"]["anchor"])
        self.give(self.pete, stone=2)
        self.h.act("Pete", "g_craft", recipe="planter")
        self.assertEqual(self.h.act("Pete", "g_world")["result"]["world"]["chest"].get("wood", 0), 1)

    def test_stalls_sell_while_the_owner_is_away(self):
        self.give(self.pete, stall=1, fiber=4, coins=0)
        self.move("Pete", 600, 560)
        pid = self.h.act("Pete", "g_place", item="stall", x=600, y=600)["result"]["id"]
        self.h.act("Pete", "g_stall_list", pid=pid, item="fiber", n=4, price=3)
        self.h.act("Pete", "play_stop")
        self.move("Ada", 600, 560)
        with self.assertRaises(ActionError):
            self.h.act("Ada", "g_stall_buy", pid=pid, idx=5)
        self.h.act("Ada", "g_stall_buy", pid=pid, idx=0, n=2)
        self.assertEqual(self.inv(self.ada)[0]["fiber"], 2)
        self.assertEqual(self.inv(self.pete)[1], 6)
        self.assertEqual(self.h.act("Ada", "g_world")["result"]["world"]["placed"][0]["data"]["goods"][0]["n"], 2)

    def test_contracts_hold_the_reward_until_delivered(self):
        self.give(self.ada, coins=30)
        cid = self.h.act("Ada", "g_contract", want={"stone": 3}, reward=12)["result"]["id"]
        self.assertEqual(self.inv(self.ada)[1], 18)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_contract_fill", id=cid)
        self.give(self.pete, stone=3)
        self.h.act("Pete", "g_contract_fill", id=cid)
        self.assertEqual(self.inv(self.ada)[0]["stone"], 3)
        self.assertEqual(self.inv(self.pete)[1], C.START_COINS + 12)
        with self.assertRaises(ActionError):
            self.h.act("Pete", "g_contract_fill", id=cid)
        cid = self.h.act("Ada", "g_contract", want={"wood": 1}, reward=5)["result"]["id"]
        self.h.act("Ada", "g_contract_cancel", id=cid)
        self.assertEqual(self.inv(self.ada)[1], 18)


if __name__ == "__main__":
    unittest.main()
