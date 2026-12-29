from __future__ import annotations

import json
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend import config, server, store


class StoreAndApiTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.orig_listings = store.LISTINGS_FILE
        self.orig_state = store.STATE_FILE
        store.LISTINGS_FILE = Path(self.tmpdir.name) / "listings.json"
        store.STATE_FILE = Path(self.tmpdir.name) / "user_state.json"

        store.atomic_write_json(
            store.LISTINGS_FILE,
            {
                "updated_at": "2026-12-29",
                "target": "Packinox",
                "sources": [],
                "source_status": {},
                "listings": [
                    {
                        "id": "t-1",
                        "title": "T2 Saint-Cosme",
                        "type": "T2",
                        "price": 560,
                        "surface": 40,
                        "neighborhood": "Saint-Cosme",
                        "walk_min": 21,
                        "url": "https://example.com/t1",
                        "stale": False,
                    }
                ],
            },
        )

    def tearDown(self):
        store.LISTINGS_FILE = self.orig_listings
        store.STATE_FILE = self.orig_state
        self.tmpdir.cleanup()

    def test_state_patch_and_validation(self):
        updated = store.update_state(
            {
                "favorites": ["t-1", "t-1", ""],
                "statuses": {"t-1": "a_voir", "bad": "not_a_status"},
                "notes": {"t-1": "SECRET NOTE DO NOT LEAK"},
                "follow_ups": {"t-1": "2026-12-30", "bad": "not-a-date"},
            }
        )
        self.assertEqual(updated["favorites"], ["t-1"])
        self.assertEqual(updated["statuses"], {"t-1": "a_voir"})
        self.assertEqual(updated["follow_ups"], {"t-1": "2026-12-30"})

    def test_ics_excludes_private_notes(self):
        store.update_state(
            {
                "notes": {"t-1": "TOP_SECRET_PHONE_NUMBER"},
                "follow_ups": {"t-1": "2026-12-30"},
            }
        )
        ics = store.build_follow_ups_ics()
        self.assertIn("BEGIN:VCALENDAR", ics)
        self.assertIn("T2 Saint-Cosme", ics)
        self.assertIn("DTSTART;VALUE=DATE:20261230", ics)
        self.assertNotIn("TOP_SECRET_PHONE_NUMBER", ics)

    def test_manual_listing_add_and_delete(self):
        listing, state = store.add_manual_listing(
            {
                "title": "Studio Gare",
                "price": 490,
                "surface": 24,
                "url": "https://www.leboncoin.fr/example",
                "furnished": True,
                "fiber": "confirmed",
            }
        )
        self.assertTrue(listing["manual"])
        self.assertEqual(len(state["manual_listings"]), 1)
        after = store.delete_manual_listing(listing["id"])
        self.assertEqual(len(after["manual_listings"]), 0)

    def test_walk_estimate_packinox_is_near_zero(self):
        mins = store.estimate_walk_minutes(config.PACKINOX_LAT, config.PACKINOX_LON)
        self.assertLessEqual(mins, 3)

    def _call_handler(self, method: str, path: str, body: dict | None = None):
        import io

        raw_body = json.dumps(body).encode("utf-8") if body is not None else b""
        req_lines = [
            f"{method} {path} HTTP/1.1",
            "Host: 127.0.0.1",
            "Content-Type: application/json",
            f"Content-Length: {len(raw_body)}",
            "",
            "",
        ]
        raw_req = "\r\n".join(req_lines).encode("latin-1") + raw_body
        rfile = io.BytesIO(raw_req)
        wfile = io.BytesIO()

        class DummySock:
            def makefile(self, mode, *args, **kwargs):
                return rfile if "r" in mode else wfile

            def sendall(self, data):
                wfile.write(data)

        handler = server.Handler(DummySock(), ("127.0.0.1", 0), None)
        response_bytes = wfile.getvalue()
        head, _, payload = response_bytes.partition(b"\r\n\r\n")
        status_code = int(head.splitlines()[0].split()[1])
        return status_code, payload

    def test_http_endpoints(self):
        code, body = self._call_handler("GET", "/api/health")
        self.assertEqual(code, 200)
        health = json.loads(body.decode("utf-8"))
        self.assertEqual(health["app"], "chalon-logement-v2")
        self.assertTrue(health["ok"])

        code, body = self._call_handler("GET", "/")
        self.assertEqual(code, 200)
        html = body.decode("utf-8")
        self.assertIn("Chalon Logement", html)
        self.assertIn("/js/app.js", html)

        code, body = self._call_handler("GET", "/api/listings")
        self.assertEqual(code, 200)
        payload = json.loads(body.decode("utf-8"))
        self.assertEqual(len(payload["listings_data"]["listings"]), 1)

        code, body = self._call_handler("POST", "/api/state", {"favorites": ["t-1"]})
        self.assertEqual(code, 200)
        state = json.loads(body.decode("utf-8"))
        self.assertEqual(state["favorites"], ["t-1"])

        code, body = self._call_handler("GET", "/api/ics")
        self.assertEqual(code, 200)
        self.assertIn("BEGIN:VCALENDAR", body.decode("utf-8"))

        # Ratings & custom tags validation & persistence
        code, body = self._call_handler("POST", "/api/state", {"ratings": {"t-1": 5, "bad": 99}, "tags": {"t-1": ["Calme", "calme", "Balcon"]}})
        self.assertEqual(code, 200)
        patched = json.loads(body.decode("utf-8"))
        self.assertEqual(patched["ratings"], {"t-1": 5})
        self.assertEqual(patched["tags"], {"t-1": ["Calme", "Balcon"]})

        # CSV export
        code, body = self._call_handler("GET", "/api/export.csv")
        self.assertEqual(code, 200)
        csv_text = body.decode("utf-8")
        self.assertIn("T2 Saint-Cosme", csv_text)
        self.assertIn(";5;Calme, Balcon;", csv_text)

        # Manual listing create + PUT edit
        code, body = self._call_handler("POST", "/api/manual", {"title": "Studio Test", "price": 450})
        self.assertEqual(code, 201)
        mid = json.loads(body.decode("utf-8"))["listing"]["id"]
        code, body = self._call_handler("PUT", f"/api/manual/{mid}", {"title": "Studio Modifié", "price": 470})
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body.decode("utf-8"))["listing"]["title"], "Studio Modifié")

        # JSON backup import
        code, body = self._call_handler("POST", "/api/import", {"user_state": {"favorites": ["t-1"], "ratings": {"t-1": 4}}})
        self.assertEqual(code, 200)
        imported = json.loads(body.decode("utf-8"))
        self.assertEqual(imported["favorites"], ["t-1"])
        self.assertEqual(imported["ratings"], {"t-1": 4})


if __name__ == "__main__":
    unittest.main()
