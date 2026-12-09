import unittest

from helpers import ActionError, Household
from starstead import world as W


class AvatarAppearanceTests(unittest.TestCase):
    def setUp(self):
        self.h = Household()
        self.addCleanup(self.h.close)
        self.member = self.h.setup()

    def test_frontier_outfit_and_face_options_are_saved_and_sent_into_play(self):
        look = {"style": "braid", "top": "work-vest", "trousers": "patched", "boots": "riding",
                "face_width": 74, "jaw": 32, "nose": 61, "eyes": 43, "face_length": 71, "brow_height": 24}
        self.h.act("Pete", "appearance", **look)
        self.h.st.__dict__["_players"] = {}
        entered = self.h.act("Pete", "play_start")["enter"]["player"]["appearance"]
        for key, value in look.items():
            self.assertEqual(entered[key], value)

    def test_makeup_parts_and_facial_hair_reach_other_players(self):
        self.h.add("Ada")
        defaults = self.h.state("Ada")["me"]["player"]["appearance"]
        parts = ("eyeshadow", "eyeliner", "blush", "lipstick")
        self.assertEqual([defaults[k] for k in (*parts, "facial_hair")], ["none"] * 5)
        self.h.act("Ada", "appearance", gender="female", eyeshadow="plum", eyeliner="winged", lipstick="red")
        self.h.act("Ada", "appearance", gender="male", facial_hair="short-beard")
        self.h.act("Ada", "appearance", eyeshadow="unknown", blush="glitter", facial_hair="unknown")
        self.h.st.__dict__["_players"] = {}
        self.h.act("Ada", "play_start")
        look = self.h.act("Pete", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual([look[k] for k in (*parts, "facial_hair")], ["plum", "winged", "none", "red", "short-beard"])
        self.h.act("Ada", "appearance", gender="female", eyeliner="none", blush="peach")
        look = self.h.state("Ada")["me"]["player"]["appearance"]
        self.assertEqual([look[k] for k in parts], ["plum", "none", "peach", "red"])

    def test_a_saved_makeup_look_is_kept_in_parts(self):
        st = self.h.st
        with st.tx():
            p = W.player(st, self.member)
            p["appearance"] = {**p["appearance"], "gender": "female", "makeup": "copper"}
            for key in ("eyeshadow", "eyeliner", "blush", "lipstick"):
                p["appearance"].pop(key, None)
            W.save_player(st, self.member, p)
        st.__dict__["_players"] = {}
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        self.assertNotIn("makeup", look)
        self.assertEqual([look[k] for k in ("eyeshadow", "eyeliner", "blush", "lipstick")], ["copper", "fine", "peach", "coral"])
        self.h.act("Pete", "appearance", lipstick="none")
        st.__dict__["_players"] = {}
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        self.assertEqual([look[k] for k in ("eyeshadow", "lipstick")], ["copper", "none"])

    def test_old_players_get_a_complete_outfit_and_blank_choices_cannot_remove_it(self):
        st = self.h.st
        old = {"skin": "#94613f", "hair": "#2b211c", "jacket": "#6f8f5c", "style": "bun", "cosmetic": ""}
        with st.tx():
            p = W.player(st, self.member)
            p["appearance"] = old
            W.save_player(st, self.member, p)
        st.__dict__["_players"] = {}
        self.h.act("Pete", "appearance", top="", trousers=None, boots="remove", face_width=-4, jaw=True, nose=101, eyes="40")
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        for key, value in old.items():
            self.assertEqual(look[key], value)
        self.assertEqual((look["top"], look["trousers"], look["boots"]), ("field-jacket", "work", "lace-up"))
        self.assertEqual([look[key] for key in ("face_width", "jaw", "nose", "eyes", "face_length", "brow_height")], [50] * 6)

    def test_a_stale_avatar_editor_cannot_save_to_another_profile(self):
        self.h.add("Ada")
        with self.assertRaisesRegex(ActionError, "profile"):
            self.h.act("Ada", "appearance", member_id=self.member, style="braid", face_width=90)
        self.assertEqual(self.h.state("Ada")["me"]["player"]["appearance"]["style"], "short")

    def test_female_avatar_keeps_the_same_appearance_choices_and_reaches_other_players(self):
        self.h.add("Ada")
        self.assertIn("female", self.h.state("Ada")["appearanceOptions"]["gender"])
        look = {"gender": "female", "style": "cropped", "top": "field-jacket", "trousers": "trail", "boots": "riding", "jaw": 72}
        self.h.act("Ada", "appearance", **look)
        self.h.act("Ada", "appearance", gender="unknown")
        self.h.st.__dict__["_players"] = {}
        view = self.h.act("Ada", "play_start")["enter"]["player"]["appearance"]
        self.assertEqual({key: view[key] for key in look}, look)
        live = self.h.act("Pete", "play_start")["enter"]["live"]["others"]
        self.assertEqual(live[0]["appearance"]["gender"], "female")

    def test_body_shape_sliders_are_saved_and_older_looks_start_in_the_middle(self):
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            for key in ("height", "build", "shoulders", "hips"):
                player["appearance"].pop(key, None)
            player["appearance"]["jaw"] = 70
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        self.assertEqual([look[k] for k in ("height", "build", "shoulders", "hips", "jaw")], [50, 50, 50, 50, 70])
        self.h.act("Pete", "appearance", height=12, build=88, shoulders=0, hips=100)
        self.h.act("Pete", "appearance", height=140, build="60")          # out of range or not a number: ignored
        st.__dict__["_players"] = {}
        entered = self.h.act("Pete", "play_start")["enter"]["player"]["appearance"]
        self.assertEqual([entered[k] for k in ("height", "build", "shoulders", "hips")], [12, 88, 0, 100])

    def test_older_avatar_gets_the_original_body_option(self):
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            player["appearance"].pop("gender", None)
            player["appearance"].update(style="side-part", face_width=63)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        self.assertEqual((look["gender"], look["style"], look["face_width"]), ("male", "side-part", 63))

    def test_mouth_and_ear_sliders_default_to_neutral_and_reach_other_players(self):
        labels = {"mouth_shape": "Mouth shape", "lip_thickness": "Lip thickness",
                  "ear_position": "Ear position", "ear_shape": "Ear shape", "ear_size": "Ear size"}
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            for key in labels:
                player["appearance"].pop(key, None)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        state = self.h.state("Pete")
        for key, label in labels.items():
            self.assertEqual(state["appearanceSliders"][key], label)
        look = state["me"]["player"]["appearance"]
        self.assertEqual([look[key] for key in labels], [50] * 5)
        self.h.add("Ada")
        wanted = dict(mouth_shape=0, lip_thickness=100, ear_position=84, ear_shape=17, ear_size=64)
        self.h.act("Pete", "appearance", **wanted)
        self.h.act("Pete", "appearance", mouth_shape=-1, lip_thickness=True, ear_position=101, ear_shape="25", ear_size=None)
        st.__dict__["_players"] = {}
        self.h.act("Pete", "play_start")
        look = self.h.act("Ada", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual({key: look[key] for key in labels}, wanted)

    def test_eyes_brows_nose_width_and_bald_are_saved_and_older_looks_get_the_usual_ones(self):
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            for key in ("iris", "brows", "nose_width"):
                player["appearance"].pop(key, None)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        look = self.h.state("Pete")["me"]["player"]["appearance"]
        self.assertEqual((look["iris"], look["brows"], look["nose_width"]), ("#6a4a30", "soft", 50))
        options = self.h.state("Pete")["appearanceOptions"]
        self.assertIn("bald", options["style"])
        self.assertEqual(len(options["iris"]), 6)
        self.assertIn("Nose width", self.h.state("Pete")["appearanceSliders"].values())
        self.h.act("Pete", "appearance", style="bald", iris="#4c7896", brows="arched", nose_width=20)
        self.h.act("Pete", "appearance", iris="#ff00ff", brows="unibrow")        # not on offer: ignored
        st.__dict__["_players"] = {}
        entered = self.h.act("Pete", "play_start")["enter"]["player"]["appearance"]
        self.assertEqual([entered[k] for k in ("style", "iris", "brows", "nose_width")], ["bald", "#4c7896", "arched", 20])

    def test_long_curly_hairstyle_is_offered_alongside_short_curly_and_reaches_other_players(self):
        options = self.h.state("Pete")["appearanceOptions"]["style"]
        self.assertIn("curly", options)
        self.assertIn("long-curly", options)
        self.h.add("Ada")
        self.h.act("Ada", "appearance", gender="female", style="long-curly")
        self.h.st.__dict__["_players"] = {}
        self.h.act("Ada", "play_start")
        live = self.h.act("Pete", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual((live["gender"], live["style"]), ("female", "long-curly"))

    def test_expression_and_stance_are_saved_defaulted_and_shared(self):
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            player["appearance"].pop("expression", None)
            player["appearance"].pop("stance", None)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        state = self.h.state("Pete")
        self.assertEqual(state["appearanceOptions"]["expression"], ["calm", "warm", "bright", "focused", "wry"])
        self.assertEqual(state["appearanceOptions"]["stance"], ["relaxed", "confident", "easygoing", "attentive"])
        look = state["me"]["player"]["appearance"]
        self.assertEqual((look["expression"], look["stance"]), ("calm", "relaxed"))
        self.h.add("Ada")
        self.h.act("Ada", "appearance", gender="female", expression="wry", stance="confident")
        self.h.act("Ada", "appearance", expression="scowling", stance="slouching")  # invalid choices ignored
        st.__dict__["_players"] = {}
        self.h.act("Ada", "play_start")
        live = self.h.act("Pete", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual((live["expression"], live["stance"]), ("wry", "confident"))

    def test_full_beard_glasses_freckles_lines_and_new_jacket_swatches_save_and_sync(self):
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            for k in ("glasses", "freckles", "lines"):
                player["appearance"].pop(k, None)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        state = self.h.state("Pete")
        opts = state["appearanceOptions"]
        self.assertIn("full-beard", opts["facial_hair"])
        self.assertEqual(opts["glasses"], ["none", "round", "horn", "halfrim"])
        self.assertEqual(opts["freckles"], ["none", "cheeks", "sunkissed"])
        self.assertEqual(opts["lines"], ["none", "laugh", "seasoned"])
        self.assertIn("#384c63", opts["jacket"])
        self.assertIn("#8c7a5b", opts["jacket"])
        look = state["me"]["player"]["appearance"]
        self.assertEqual((look["glasses"], look["freckles"], look["lines"]), ("none", "none", "none"))

        self.h.add("Ada")
        wanted = dict(gender="male", facial_hair="full-beard", glasses="horn", freckles="sunkissed", lines="seasoned", jacket="#384c63")
        self.h.act("Pete", "appearance", **wanted)
        self.h.act("Pete", "appearance", glasses="monocle", freckles="polka", lines="ancient")  # invalid: ignored
        st.__dict__["_players"] = {}
        self.h.act("Pete", "play_start")
        live = self.h.act("Ada", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual({k: live[k] for k in wanted}, wanted)

    def test_face_presets_scars_and_colonist2d_atlases(self):
        from pathlib import Path
        st = self.h.st
        with st.tx():
            player = W.player(st, self.member)
            player["appearance"].pop("face_preset", None)
            player["appearance"].pop("scar", None)
            W.save_player(st, self.member, player)
        st.__dict__["_players"] = {}
        state = self.h.state("Pete")
        opts = state["appearanceOptions"]
        self.assertEqual(opts["face_preset"], ["classic", "angular", "soft", "broad"])
        self.assertEqual(opts["scar"], ["none", "brow", "cheek", "chin", "bridge"])
        look = state["me"]["player"]["appearance"]
        self.assertEqual((look["face_preset"], look["scar"]), ("classic", "none"))

        self.h.add("Ada")
        self.h.act("Ada", "appearance", gender="female", face_preset="angular", scar="brow")
        self.h.act("Ada", "appearance", face_preset="cartoon", scar="laser")  # invalid: ignored
        st.__dict__["_players"] = {}
        self.h.act("Ada", "play_start")
        live = self.h.act("Pete", "play_start")["enter"]["live"]["others"][0]["appearance"]
        self.assertEqual((live["face_preset"], live["scar"]), ("angular", "brow"))

        art_dir = Path(__file__).resolve().parent.parent / "static" / "art" / "colonist2d"
        for fname in ("heads-atlas.png", "hair-atlas.png", "body-atlas.png"):
            fpath = art_dir / fname
            self.assertTrue(fpath.is_file(), f"Missing {fname}")
            data = fpath.read_bytes()
            self.assertTrue(data.startswith(b"\x89PNG\r\n\x1a\n"), f"Invalid PNG header in {fname}")
            self.assertGreater(len(data), 100_000, f"Unexpectedly small atlas {fname}")
