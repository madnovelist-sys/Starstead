"""End-to-end over real HTTP: cookies, static files, and the action endpoint."""
import http.cookiejar
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import helpers  # noqa: F401  (sets sys.path)
from starstead import web
from starstead.store import open_store


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.st = open_store(os.path.join(cls.dir.name, "h.sqlite3"))
        web.Handler.st = cls.st
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), web.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.st.db.close()
        cls.dir.cleanup()

    def client(self):
        return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, opener, op, **data):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/api/act", data=json.dumps({"op": op, **data}).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        try:
            with opener.open(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def get(self, opener, path):
        with opener.open(f"http://127.0.0.1:{self.port}{path}") as r:
            return r.status, r.headers.get("Content-Type"), r.read()

    def test_full_flow(self):
        admin, kid = self.client(), self.client()
        _, _, body = self.get(admin, "/api/state")
        self.assertTrue(json.loads(body)["setup"])
        code, r = self.call(admin, "setup", household="Http House", tz="America/Indiana/Indianapolis", name="Pete", pin="1234")
        self.assertEqual(code, 200)
        self.assertEqual(r["state"]["me"]["name"], "Pete")
        code, _ = self.call(admin, "member_add", name="Ada", pin="4321")
        self.assertEqual(code, 200)
        # the kid's browser sees the login screen, not Pete's data
        _, _, body = self.get(kid, "/api/state")
        s = json.loads(body)
        self.assertTrue(s["login"])
        ada = next(m["id"] for m in s["members"] if m["name"] == "Ada")
        code, r = self.call(kid, "login", member_id=ada, pin="0000")
        self.assertEqual(code, 403)
        code, r = self.call(kid, "login", member_id=ada, pin="4321")
        self.assertEqual(code, 200)
        code, r = self.call(kid, "member_add", name="Sneaky", pin="1111")
        self.assertEqual(code, 403)
        # play session and a world action
        code, r = self.call(kid, "play_start")
        self.assertEqual(code, 200)
        self.assertIn("scenes", r["content"])
        code, r = self.call(kid, "g_pos", x=748, y=645, facing=1, moving=False)
        self.assertEqual(code, 200)
        code, r = self.call(kid, "g_gather", node="salvage")
        self.assertEqual(code, 200)
        self.assertIn("scraper", r["player"]["tools"])
        code, r = self.call(kid, "g_debug", give={"alloy": 99})
        self.assertEqual(code, 404)          # debug actions are off unless STARSTEAD_DEBUG=1
        code, r = self.call(kid, "play_stop")
        self.assertEqual(code, 200)
        code, r = self.call(kid, "g_gather", node="salvage")
        self.assertEqual(code, 409)
        # static files
        code, ctype, body = self.get(admin, "/")
        self.assertIn(b"Starstead", body)
        code, ctype, _ = self.get(admin, "/js/game/game.js")
        self.assertIn("javascript", ctype)
        code, ctype, _ = self.get(admin, "/art/forest.webp")
        self.assertEqual(ctype, "image/webp")
        for asset, expected in [
            ("illustrated-field-atlas.png", "image/png"),
            ("illustrated-grove-atlas.png", "image/png"),
            ("illustrated-fernwild.jpg", "image/jpeg"),
            ("illustrated-homestead.jpg", "image/jpeg"),
            ("illustrated-workshop.jpg", "image/jpeg"),
        ]:
            with self.subTest(asset=asset):
                code, ctype, body = self.get(admin, f"/art/{asset}")
                self.assertEqual((code, ctype), (200, expected))
                self.assertGreater(len(body), 0)
        with self.assertRaises(urllib.error.HTTPError):
            self.get(admin, "/../starstead/store.py")
        # logout clears the session
        code, r = self.call(kid, "logout")
        _, _, body = self.get(kid, "/api/state")
        self.assertTrue(json.loads(body)["login"])


if __name__ == "__main__":
    unittest.main()
